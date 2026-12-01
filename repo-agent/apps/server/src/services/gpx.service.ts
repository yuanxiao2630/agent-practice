import { z } from 'zod'
import { gpxFilename, saveGpx } from '../storage/artifact.repo.ts'

const point = z.strictObject({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).lt(180),
    elevation: z.number().min(-15_000).max(100_000).optional(),
})

export const gpxExport = z.strictObject({
    filename: gpxFilename.optional().describe('例如 route_100km.gpx，文件名可使用字母、数字、下划线或连字符'),
    title: z.string().trim().min(1).max(150).regex(/^[^\p{Cc}\p{Cs}\ufffe\uffff]+$/u),
    points: z.array(point).min(2).max(20_000).describe('按行进顺序排列的 WGS84 经纬度轨迹点，elevation 为可选的海拔米数'),
})

function escapeXml(value: string): string {
    return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export async function exportGpx(sessionId: string, input: z.infer<typeof gpxExport>) {
    const tracks = input.points.map(({ lat, lon, elevation }) => {
        const altitude = elevation === undefined ? '' : `<ele>${elevation.toFixed(2)}</ele>`
        // 舍入后，紧邻日期变更线西侧的值仍须小于 180。
        const longitude = lon.toFixed(8) === '180.00000000' ? '179.99999999' : lon.toFixed(8)
        return `      <trkpt lat="${lat.toFixed(8)}" lon="${longitude}">${altitude}</trkpt>`
    })
    const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Repo Agent" xmlns="http://www.topografix.com/GPX/1/1">',
        '  <trk>',
        `    <name>${escapeXml(input.title)}</name>`,
        '    <trkseg>',
        ...tracks,
        '    </trkseg>',
        '  </trk>',
        '</gpx>',
        '',
    ].join('\n')
    return saveGpx(sessionId, input.filename ?? 'route.gpx', xml)
}
