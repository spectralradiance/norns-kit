import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import sharp from 'sharp'

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

/** A Windows icon file with a picture for each size it's shown at. */
export async function iconFile(picture: string | Buffer): Promise<Buffer> {
  const images = await Promise.all(
    SIZES.map((size) => sharp(picture, { density: 300 }).resize(size, size).png().toBuffer()),
  )
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let at = head.length
  images.forEach((image, i) => {
    const entry = 6 + 16 * i
    head.writeUInt8(SIZES[i]! % 256, entry)
    head.writeUInt8(SIZES[i]! % 256, entry + 1)
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(image.length, entry + 8)
    head.writeUInt32LE(at, entry + 12)
    at += image.length
  })
  return Buffer.concat([head, ...images])
}

/** Electron under the app's own name and icon, in `folder`, ready for the app to be put in. */
export async function makeProgram(options: {
  electron: string
  folder: string
  name: string
  version: string
  icon: string
}) {
  const { electron, folder, name, version, icon } = options
  await cp(electron, folder, { recursive: true })
  await rm(join(folder, 'resources', 'default_app.asar'), { force: true })
  const plain = join(folder, 'electron.exe')
  const program = NtExecutable.from(await readFile(plain))
  const resources = NtExecutableResource.from(program)

  const ico = await iconFile(icon)
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries)
  Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    group!.id,
    group!.lang,
    Data.IconFile.from(ico).icons.map((i) => i.data),
  )

  const [info] = Resource.VersionInfo.fromEntries(resources.entries)
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((n) => parseInt(n, 10) || 0)
  info!.setFileVersion(major, minor, patch, 0)
  info!.setProductVersion(major, minor, patch, 0)
  for (const language of info!.getAllLanguagesForStringValues())
    info!.setStringValues(language, {
      ProductName: name,
      FileDescription: name,
      InternalName: name,
      OriginalFilename: `${name}.exe`,
      CompanyName: 'Norn apps',
    })
  info!.outputToResourceEntries(resources.entries)
  resources.outputResource(program)
  await writeFile(join(folder, `${name}.exe`), Buffer.from(program.generate()))
  await rm(plain)
  await writeFile(join(folder, 'icon.ico'), ico)
}
