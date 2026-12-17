# Resumable uploads

Clients upload large files in parts, so an interrupted upload resumes where it stopped instead of starting over.

## Requirements

- A file is visible to other users only after its upload is complete.
- A completed upload's file can always be downloaded in full.
- An upload can take up to 6 hours, for example over a slow connection.
- Storage used by abandoned uploads is reclaimed.

## Flow

1. **Start.** The client asks to upload a file of a given size. The server creates an upload record with status `pending`, the number of parts the file needs, and the time it was started, and returns the upload's ID.
2. **Upload a part.** The client sends one part at a time with its part number. The server stores the part and adds its number to the record's list of received parts. Sending a part again replaces it.
3. **Complete.** When the client has sent every part, it asks to complete the upload. If the record's list of received parts contains every part number, the server sets the status to `complete`, and the file becomes visible and downloadable. Otherwise, the server rejects the request and the client sends the missing parts.

## Cleanup

A cleanup job runs every 10 minutes. For each upload that has been `pending` for more than 1 hour since it was started, the job deletes the upload's stored parts to reclaim storage. The job leaves the upload record in place so that the client can see the upload's history.

## Downloads

A download of a `complete` file reads its parts from storage in order.
