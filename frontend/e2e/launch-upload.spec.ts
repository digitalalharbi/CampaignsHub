import { expect, test } from '@playwright/test'
import { AUTH, seededProject, selectProject } from './helpers'

/** A real 8×8 PNG: the server checks the file by its own bytes, so a name or a type alone would be refused. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGNkYPjPQAxgGlWIBQA35wEP2l2bbgAAAABJRU5ErkJggg==', 'base64')

/**
 * LAUNCH-UPLOAD-001 — the content step's drop zone sends a file to the real server in pieces, the server checks it by its bytes,
 * and the page shows it ready; a type the platforms do not take is refused in the page. Nothing is sent to any platform here.
 */
test.describe('the launcher’s upload', () => {
  test.use({ storageState: AUTH.owner })

  test('an image dropped on the content step is uploaded and shown ready; a GIF is refused', async ({ page, request }) => {
    await selectProject(page, await seededProject(request, 'متجر تجريبي — Demo'))
    await page.goto('/agency/launch')
    const dialog = page.getByTestId('launch-objective')
    await dialog.waitFor({ state: 'visible', timeout: 30_000 })
    await page.getByTestId('launch-objective-sales').click()
    await page.getByTestId('launch-objective-next').click()
    await page.getByTestId('launch-sheet-close').click()
    await page.getByTestId('launch-edit-content').click()

    await page.getByTestId('launch-upload-input').setInputFiles({ name: 'a.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
    await expect(page.getByTestId('launch-upload-error')).toContainText('JPG')

    await page.getByTestId('launch-upload-input').setInputFiles({ name: 'ring.png', mimeType: 'image/png', buffer: PNG })
    await expect(page.getByTestId('launch-upload-ready')).toContainText('ring.png', { timeout: 30_000 })
    await page.getByTestId('launch-upload-remove').click()
    await expect(page.getByTestId('launch-upload-drop')).toBeVisible()
  })
})
