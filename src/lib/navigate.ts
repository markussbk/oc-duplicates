/**
 * Navigation helper: opens a file in the OpenCloud files app,
 * scrolled to and highlighted.
 *
 * Strategy: navigate to the personal space root with a `fileId` query param.
 * The files app's DriveResolver has built-in handling for `fileId` — it
 * resolves the file's location (space + folder) and navigates there.
 * We also pass `scrollTo` (same value) so the useScrollTo composable
 * highlights the file once the folder's file list has loaded.
 *
 * URL format: /files/spaces/personal?fileId=<id>&scrollTo=<id>
 */

/**
 * Navigate to the folder containing `filePath` and highlight the file.
 *
 * @param filePath - the file's path relative to the drive root, e.g. "Photos/vacation.jpg"
 * @param fileId - the server resource id (oc:fileid) for the file
 */
export function navigateToFile(filePath: string, fileId: string | null): void {
  if (!fileId) {
    // No server file id available — fall back to navigating to the folder
    // without highlighting.
    const lastSlash = filePath.lastIndexOf('/')
    const folder = lastSlash > 0 ? filePath.slice(0, lastSlash) : ''
    const folderPath = folder ? `/${folder}` : ''
    window.location.assign(`/files/spaces/personal${folderPath}`)
    return
  }

  window.location.assign(
    `/files/spaces/personal?fileId=${encodeURIComponent(fileId)}&scrollTo=${encodeURIComponent(fileId)}`
  )
}
