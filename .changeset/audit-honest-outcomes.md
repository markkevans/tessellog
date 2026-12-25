---
"@tessellog/audit-trail": minor
---

When the add behind `record` rejects, the recorder clears the pending event, so `resumeSession` no longer adds an event the caller was told had failed. A pending event is still finished after the process stops part-way through. A verified audit of a session with no closing event now says so: "…, but the session has no closing event, so later events may have been left out". The file evidence store writes each file to a synced temporary file and renames or links it into place, so a power cut can't leave a truncated event or pending file.
