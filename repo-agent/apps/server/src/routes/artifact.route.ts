import { HttpError } from '../http/errors.ts'
import { gpxFilename, readArtifact } from '../storage/artifact.repo.ts'
import { storageId } from '../storage/workspace.repo.ts'
import type { Ctx } from './types.ts'

export async function downloadArtifactRoute({ req, res }: Ctx) {
    const sessionId = storageId.safeParse(req.query.sessionId)
    const filename = gpxFilename.safeParse(req.query.filename)
    if (!sessionId.success || !filename.success) throw new HttpError(400, '会话 ID 或文件名无效')

    const data = await readArtifact(sessionId.data, filename.data)
    if (!data) throw new HttpError(404, '找不到导出文件')
    res.attachment(filename.data)
        .type('application/gpx+xml')
        .set('Cache-Control', 'private, no-store')
        .set('X-Content-Type-Options', 'nosniff')
        .send(data)
}
