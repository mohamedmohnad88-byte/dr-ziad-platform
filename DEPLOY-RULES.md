# Deploying `firestore.rules`

The rules in this repo are the real ones, but nothing deploys them: the GitHub
Pages workflow only builds the site. Until that changes, publishing them is a
manual step in the Firebase console, and it takes about a minute.

There is no way to deploy rules from CI without a service account or a
`FIREBASE_TOKEN` secret. That secret would let anyone who can read this repo's
actions rewrite the database rules, so we are not adding one. What CI does
instead is run the same rules against the Firestore emulator on every push
(`npm run check:rules`), so a change that breaks a rule fails the build.

## Publish the rules (about a minute)

1. Open <https://console.firebase.google.com/project/dr-ziad-platform/firestore/rules>
   and sign in as the account that owns the project.
2. Click in the editor, select everything (`Ctrl+A` / `Cmd+A`) and delete it.
3. Open `firestore.rules` from this repo, copy the whole file, paste it into the
   editor.
4. Press **Publish**. Wait for the "Rules published" confirmation.
5. Sanity check: reload the site, sign in as a student, and open a lesson they
   own. The video plays; a lesson they do not own says the content is not
   available.

## Order matters when the rules and the code change together

Publish the rules **first**, then push the code. The other way round, a student
would be looking at a lesson whose video the deployed rules still refuse to
serve.

## What the current rules expect

| Document | Shape |
| --- | --- |
| `purchases/{uid}_{lessonId}` | one document per entitlement |
| `attendance/{uid}_{lessonId}` | same key, for access earned by attending |
| `lessons/{lessonId}` | public metadata: title, description, price, status, thumbnail, hasVideo |
| `lessonContent/{lessonId}` | the paid content: `media.youtubeId`, `media.mp4Url`, `resources[]` |

A student may read `lessonContent/{id}` only when a purchase or a present
attendance document exists for `{their uid}_{id}`. A purchase may only be
created at the lesson's current price, and only when the wallet in the same
transaction ends up exactly that much lighter.

## Before the first real student

- `studentLookup` is still world-readable in these rules and is marked
  deprecated in the file. It has to go once the new sign-in ships.
- Two lessons still carry the old `media` field in their lesson document. Delete
  those test lessons (they have no video) before handover.
