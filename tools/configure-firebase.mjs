// Merge the story rules and login domain into the current live project.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { config } from "../src/config.mjs";

const project = config.projectId;
const apply = process.argv.includes("--apply");
const token = execFileSync("gcloud", ["auth", "print-access-token", "--quiet"], {encoding: "utf8"}).trim();
async function api(url, method = "GET", body) {
  const response = await fetch(url, {method, headers: {
    Authorization: "Bearer " + token, "X-Goog-User-Project": project, "Content-Type": "application/json"
  }, body: body ? JSON.stringify(body) : undefined});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || response.statusText);
  return data;
}
const rules = "https://firebaserules.googleapis.com/v1/";
const releaseUrl = rules + "projects/" + project + "/releases/cloud.firestore";
const release = await api(releaseUrl);
const live = await api(rules + release.rulesetName);
if (live.source.files.length !== 1) throw new Error("Expected one live Firestore rules file.");
const [file] = live.source.files;
const fragment = (await readFile(new URL("../firebase/stories.rules.fragment", import.meta.url), "utf8")).trimEnd();
const begin = fragment.split("\n")[0], end = fragment.split("\n").at(-1);
const start = file.content.indexOf(begin), finish = file.content.indexOf(end);
let merged;
if (start >= 0 && finish > start && start === file.content.lastIndexOf(begin) && finish === file.content.lastIndexOf(end)) {
  merged = file.content.slice(0, start) + fragment + file.content.slice(finish + end.length);
} else {
  const tail = /\n[ \t]*\}\s*\n\}\s*$/.exec(file.content);
  if (!tail || start !== -1 || finish !== -1 || file.content.includes("/storyLibrary/") ||
      file.content.includes("/storyWordLists/") || !file.content.includes("match /databases/{database}/documents {")) {
    throw new Error("Cannot safely merge into the current Firestore rules.");
  }
  merged = file.content.slice(0, tail.index) + "\n" + fragment + file.content.slice(tail.index);
}
const files = [{...file, content: merged}];
const result = await api(rules + "projects/" + project + ":test", "POST", {source: {files}});
if (result.issues?.some(issue => issue.severity === "ERROR")) throw new Error(JSON.stringify(result.issues));
console.log("Story rules validated against live project", project);
if (apply && merged !== file.content) {
  const next = await api(rules + "projects/" + project + "/rulesets", "POST", {source: {files}});
  if ((await api(releaseUrl)).rulesetName !== release.rulesetName) throw new Error("Live rules changed. Rerun the merge.");
  await api(releaseUrl, "PATCH", {release: {name: release.name, rulesetName: next.name}});
  if ((await api(releaseUrl)).rulesetName !== next.name) throw new Error("Rules release verification failed.");
  console.log("Published story rules. Previous release:", release.rulesetName);
}
const domain = (await readFile(new URL("../CNAME", import.meta.url), "utf8")).trim();
const authUrl = "https://identitytoolkit.googleapis.com/admin/v2/projects/" + project + "/config";
const auth = await api(authUrl);
if (apply && !auth.authorizedDomains.includes(domain)) {
  await api(authUrl + "?updateMask=authorizedDomains", "PATCH", {authorizedDomains: [...auth.authorizedDomains, domain]});
  if (!(await api(authUrl)).authorizedDomains.includes(domain)) throw new Error("Login domain verification failed.");
}
console.log(apply ? "Login domain configured:" : "Login domain requested:", domain);
