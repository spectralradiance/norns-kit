import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { SOURCES } from '../apps.ts'

/** Writes each app's icon, drawn here, at every size and shape the app needs. See README.md. */
const TILE = '<rect width="512" height="512" rx="112"/>'
/** Smaller, so that no shape a phone cuts it to reaches the mark. */
const inside = (svg: string, tile: string, scale = 0.8) =>
  svg
    .replace(TILE, `${tile}<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">`)
    .replace('</svg>', '</g></svg>')

type Shape = (svg: string) => string
const asDrawn: Shape = (svg) => svg
/** To the edges, for what rounds the corners itself. */
const square: Shape = (svg) => svg.replace(TILE, '<rect width="512" height="512"/>')
const masked: Shape = (svg) => inside(svg, '<rect width="512" height="512"/>')
const round: Shape = (svg) => inside(svg, '<circle cx="256" cy="256" r="256"/>', 0.86)
const markOnly: Shape = (svg) => inside(svg, '', 0.58)

const picture = (svg: string, size: number) =>
  sharp(Buffer.from(svg), { density: 72 * Math.max(1, size / 256) })
    .resize(size, size)
    .png({ compressionLevel: 9 })

type Write = (svg: string) => Promise<[string, string | Buffer][]>
const drawing =
  (path: string): Write =>
  async (svg) => [[path, svg]]
const png =
  (path: string, size: number, shape = asDrawn): Write =>
  async (svg) => [[path, await picture(shape(svg), size).toBuffer()]]
/** No see-through part, which iPhones would fill themselves. */
const apple =
  (path: string): Write =>
  async (svg) => [
    [
      path,
      await picture(square(svg), 180).flatten({ background: '#000' }).removeAlpha().toBuffer(),
    ],
  ]

const RES = 'verdandi-writer/app/android/app/src/main/res'
const SCREENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
const launcher: Write = async (svg) =>
  (
    await Promise.all(
      Object.entries(SCREENS).flatMap(([screen, scale]) => [
        png(`${RES}/mipmap-${screen}/ic_launcher.png`, 48 * scale)(svg),
        png(`${RES}/mipmap-${screen}/ic_launcher_round.png`, 48 * scale, round)(svg),
        png(`${RES}/mipmap-${screen}/ic_launcher_foreground.png`, 108 * scale, markOnly)(svg),
      ]),
    )
  ).flat()
/** What shows while the Android app opens: the icon in the middle of the screens there are. */
const splash: Write = async (svg) => {
  const sizes = {
    mdpi: [480, 320],
    hdpi: [800, 480],
    xhdpi: [1280, 720],
    xxhdpi: [1600, 960],
    xxxhdpi: [1920, 1280],
  }
  const all = Object.entries(sizes).flatMap(([screen, [long, short]]) => [
    { path: `drawable-land-${screen}`, width: long!, height: short! },
    { path: `drawable-port-${screen}`, width: short!, height: long! },
  ])
  all.push({ path: 'drawable', width: 480, height: 320 })
  return Promise.all(
    all.map(async ({ path, width, height }): Promise<[string, Buffer]> => {
      const input = await picture(svg, Math.round(Math.min(width, height) * 0.3)).toBuffer()
      const made = sharp({ create: { width, height, channels: 4, background: '#f7f6f2' } })
      return [`${RES}/${path}/splash.png`, await made.composite([{ input }]).png().toBuffer()]
    }),
  )
}

const ICONS: Record<string, Write[]> = {
  urdr: [
    drawing('urdr-reader/desktop/icon.svg'),
    drawing('urdr-reader/public/favicon.svg'),
    png('urdr-reader/desktop/icon.png', 512),
    png('urdr-reader/public/icon-192.png', 192),
    png('urdr-reader/public/icon-512.png', 512),
    png('urdr-reader/public/icon-maskable-512.png', 512, masked),
    apple('urdr-reader/public/apple-touch-icon.png'),
  ],
  verdandi: [
    drawing('verdandi-writer/app/resources/icon.svg'),
    drawing('verdandi-writer/app/src/web/public/icon.svg'),
    png('verdandi-writer/app/resources/icon.png', 512),
    png('verdandi-writer/app/src/web/public/icon-192.png', 192),
    png('verdandi-writer/app/src/web/public/icon-512.png', 512),
    png('verdandi-writer/app/src/web/public/icon-maskable-512.png', 512, masked),
    apple('verdandi-writer/app/src/web/public/apple-touch-icon.png'),
    launcher,
    splash,
  ],
  valkyrie: [
    drawing('valkyrie-projects/desktop/icon.svg'),
    drawing('valkyrie-projects/public/favicon.svg'),
    png('valkyrie-projects/desktop/icon.png', 512),
  ],
  fylgja: [
    drawing('fylgja-care/desktop/icon.svg'),
    drawing('fylgja-care/public/favicon.svg'),
    png('fylgja-care/desktop/icon.png', 512),
  ],
  skuldr: [
    drawing('skuldr-social/desktop/icon.svg'),
    png('skuldr-social/desktop/icon.png', 512),
    drawing('skuldr-social/apps/web/src/app/icon.svg'),
    apple('skuldr-social/apps/web/src/app/apple-icon.png'),
  ],
  gjallarhorn: [drawing('norns-kit/installer/window/icon.svg')],
}

const named = process.argv.slice(2)
for (const name of named.length > 0 ? named : Object.keys(ICONS)) {
  const writes = ICONS[name]
  if (!writes) throw new Error(`There’s no icon called ${name}.`)
  const svg = await readFile(join(import.meta.dirname, `${name}.svg`), 'utf8')
  if (!svg.includes(TILE)) throw new Error(`${name}.svg needs the black square the others have.`)
  const files = (await Promise.all(writes.map((write) => write(svg)))).flat()
  for (const [path, content] of files) {
    await mkdir(dirname(join(SOURCES, path)), { recursive: true })
    await writeFile(join(SOURCES, path), content)
  }
  console.log(`${name}: ${files.length} files`)
}
