import { ipcMain, dialog, app, shell, nativeImage } from 'electron'
import { readdir, readFile, writeFile, mkdir, access, rename, unlink, rm } from 'fs/promises'
import { dirname, extname, isAbsolute, join, resolve } from 'path'
import { constants } from 'fs'

const HISTORY_FILE = join(app.getPath('userData'), 'directory-history.json')
const SETTINGS_FILE = join(app.getPath('userData'), 'settings.json')
const LAST_FILES_FILE = join(app.getPath('userData'), 'last-opened-files.json')
const EDITOR_VIEWS_FILE = join(app.getPath('userData'), 'editor-views.json')

const DEFAULT_SETTINGS = { hotkey: 'CommandOrControl+Shift+Y', headingChar: '#', sidebarLayout: 'default', outlineVisible: true, treeDefaultOpen: true }

async function loadSettings() {
  try {
    const data = await readFile(SETTINGS_FILE, 'utf-8')
    return { ...DEFAULT_SETTINGS, ...JSON.parse(data) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

async function saveSettings(settings) {
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8')
}

async function loadHistory() {
  try {
    const data = await readFile(HISTORY_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return []
  }
}

async function saveHistory(history) {
  await writeFile(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf-8')
}

async function addToHistory(dirPath) {
  const history = await loadHistory()
  if (history.includes(dirPath)) return history
  const newHistory = [...history, dirPath].slice(0, 10)
  await saveHistory(newHistory)
  return newHistory
}

async function removeFromHistory(dirPath) {
  const history = await loadHistory()
  const newHistory = history.filter((p) => p !== dirPath)
  await saveHistory(newHistory)
  return newHistory
}

async function loadLastFiles() {
  try {
    const data = await readFile(LAST_FILES_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return {}
  }
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

async function loadEditorViews() {
  try {
    const data = await readFile(EDITOR_VIEWS_FILE, 'utf-8')
    const parsed = JSON.parse(data)
    return isPlainObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function getEditorViews(rootPath) {
  if (typeof rootPath !== 'string' || !rootPath) return {}
  const allViews = await loadEditorViews()
  const views = allViews[rootPath]
  return isPlainObject(views) ? views : {}
}

async function saveEditorViews(rootPath, viewsByFile) {
  if (typeof rootPath !== 'string' || !rootPath) return
  const allViews = await loadEditorViews()
  if (isPlainObject(viewsByFile) && Object.keys(viewsByFile).length > 0) {
    allViews[rootPath] = viewsByFile
  } else {
    delete allViews[rootPath]
  }
  await writeFile(EDITOR_VIEWS_FILE, JSON.stringify(allViews, null, 2), 'utf-8')
}

async function saveLastFile(dirPath, filePath) {
  const lastFiles = await loadLastFiles()
  lastFiles[dirPath] = filePath
  await writeFile(LAST_FILES_FILE, JSON.stringify(lastFiles, null, 2), 'utf-8')
}

async function getLastFile(dirPath) {
  const lastFiles = await loadLastFiles()
  const filePath = lastFiles[dirPath] || null
  if (!filePath) return null
  try {
    await access(filePath, constants.F_OK)
    return filePath
  } catch {
    return null
  }
}

async function buildTree(dirPath) {
  const entries = await readdir(dirPath, { withFileTypes: true })
  const items = []

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory: true,
        children: []
      })
    } else {
      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory: false
      })
    }
  }

  items.sort((a, b) => {
    if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name)
    return a.isDirectory ? -1 : 1
  })

  return items
}

async function buildTreeRecursive(dirPath) {
  const entries = await readdir(dirPath, { withFileTypes: true })
  const items = []

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      const children = await buildTreeRecursive(fullPath)
      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory: true,
        children
      })
    } else {
      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory: false
      })
    }
  }

  items.sort((a, b) => {
    if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name)
    return a.isDirectory ? -1 : 1
  })

  return items
}

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.svg',
  '.mp3', '.mp4', '.wav', '.avi', '.mov', '.mkv', '.flac', '.ogg',
  '.zip', '.tar', '.gz', '.rar', '.7z', '.bz2',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat',
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  '.sqlite', '.db'
])

const MAX_SEARCH_RESULTS = 500
const MIN_ZOOM_FACTOR = 0.5
const MAX_ZOOM_FACTOR = 3.0
const ZOOM_STEP = 0.1

function clampZoomFactor(value) {
  return Math.max(MIN_ZOOM_FACTOR, Math.min(MAX_ZOOM_FACTOR, value))
}

function isMarkdownPath(filePath) {
  const extension = extname(filePath).toLowerCase()
  return extension === '.md' || extension === '.markdown'
}

function imageFileName(date, suffix = 1) {
  const timestamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
    '-',
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
    String(date.getSeconds()).padStart(2, '0')
  ].join('')
  return `image-${timestamp}${suffix === 1 ? '' : `-${suffix}`}.png`
}

async function savePastedImage(documentPath, bytes) {
  if (typeof documentPath !== 'string' || !isMarkdownPath(documentPath)) {
    throw new Error('Images can only be pasted into Markdown files')
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error('Clipboard image data is empty or invalid')
  }

  const image = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (image.isEmpty()) throw new Error('Clipboard image format is not supported')
  const png = image.toPNG()
  const assetsPath = join(dirname(documentPath), 'assets')
  await mkdir(assetsPath, { recursive: true })

  for (let suffix = 1; suffix <= 999; suffix++) {
    const name = imageFileName(new Date(), suffix)
    try {
      await writeFile(join(assetsPath, name), png, { flag: 'wx' })
      return `assets/${name}`
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  throw new Error('Could not allocate a unique image file name')
}

function isUnsafeImageSource(source) {
  return isAbsolute(source) ||
    /^[a-z][a-z0-9+.-]*:/i.test(source) ||
    /^[/\\]{2}/.test(source) ||
    /^[a-z]:[\\/]/i.test(source)
}

function readMarkdownImage(documentPath, source) {
  if (typeof documentPath !== 'string' || typeof source !== 'string' || !source) return null
  if (isUnsafeImageSource(source)) return null

  let decodedSource
  try {
    decodedSource = decodeURIComponent(source)
  } catch {
    return null
  }
  if (isUnsafeImageSource(decodedSource)) return null

  const image = nativeImage.createFromPath(resolve(dirname(documentPath), decodedSource))
  return image.isEmpty() ? null : image.toDataURL()
}

async function searchInDirectory(rootPath, keyword) {
  const results = []
  const lowerKeyword = keyword.toLowerCase()

  async function walkDir(dirPath) {
    if (results.length >= MAX_SEARCH_RESULTS) return
    let entries
    try {
      entries = await readdir(dirPath, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (results.length >= MAX_SEARCH_RESULTS) return
      if (entry.name.startsWith('.')) continue
      if (entry.name === 'node_modules') continue

      const fullPath = join(dirPath, entry.name)

      if (entry.isDirectory()) {
        await walkDir(fullPath)
      } else {
        const ext = entry.name.includes('.') ? '.' + entry.name.split('.').pop().toLowerCase() : ''
        if (BINARY_EXTENSIONS.has(ext)) continue

        try {
          const content = await readFile(fullPath, 'utf-8')
          const lines = content.split('\n')
          for (let i = 0; i < lines.length; i++) {
            if (results.length >= MAX_SEARCH_RESULTS) break
            const col = lines[i].toLowerCase().indexOf(lowerKeyword)
            if (col !== -1) {
              results.push({
                filePath: fullPath,
                line: lines[i],
                lineNumber: i + 1,
                column: col + 1
              })
            }
          }
        } catch {
          // skip files that can't be read as utf-8
        }
      }
    }
  }

  await walkDir(rootPath)
  return results
}

export { loadSettings }

export function registerIpcHandlers() {
  ipcMain.handle('dialog:openDirectory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory']
    })
    if (result.canceled) return null
    return result.filePaths[0]
  })

  ipcMain.handle('fs:readDirectory', async (_event, dirPath) => {
    try {
      return await buildTree(dirPath)
    } catch (err) {
      throw new Error(`Failed to read directory: ${err.message}`)
    }
  })

  ipcMain.handle('fs:readDirectoryRecursive', async (_event, dirPath) => {
    try {
      return await buildTreeRecursive(dirPath)
    } catch (err) {
      throw new Error(`Failed to read directory: ${err.message}`)
    }
  })

  ipcMain.handle('fs:readFile', async (_event, filePath) => {
    try {
      return await readFile(filePath, 'utf-8')
    } catch (err) {
      throw new Error(`Failed to read file: ${err.message}`)
    }
  })

  ipcMain.handle('fs:writeFile', async (_event, filePath, content) => {
    try {
      await writeFile(filePath, content, 'utf-8')
    } catch (err) {
      throw new Error(`Failed to save file: ${err.message}`)
    }
  })

  ipcMain.handle('markdown:savePastedImage', async (_event, documentPath, bytes) => {
    try {
      return await savePastedImage(documentPath, bytes)
    } catch (err) {
      throw new Error(`Failed to save pasted image: ${err.message}`)
    }
  })

  ipcMain.handle('markdown:readImage', async (_event, documentPath, source) => {
    try {
      return readMarkdownImage(documentPath, source)
    } catch (err) {
      throw new Error(`Failed to read Markdown image: ${err.message}`)
    }
  })

  ipcMain.handle('fs:createFile', async (_event, filePath) => {
    try {
      await access(filePath, constants.F_OK)
      throw new Error('File already exists')
    } catch (err) {
      if (err.message === 'File already exists') throw err
    }
    await writeFile(filePath, '', 'utf-8')
  })

  ipcMain.handle('fs:createDirectory', async (_event, dirPath) => {
    try {
      await mkdir(dirPath, { recursive: true })
    } catch (err) {
      throw new Error(`Failed to create directory: ${err.message}`)
    }
  })

  ipcMain.handle('history:get', async () => {
    return await loadHistory()
  })

  ipcMain.handle('history:add', async (_event, dirPath) => {
    return await addToHistory(dirPath)
  })

  ipcMain.handle('history:remove', async (_event, dirPath) => {
    return await removeFromHistory(dirPath)
  })

  ipcMain.handle('fs:rename', async (_event, oldPath, newPath) => {
    try {
      await rename(oldPath, newPath)
    } catch (err) {
      throw new Error(`Failed to rename: ${err.message}`)
    }
  })

  ipcMain.handle('fs:deleteFile', async (_event, filePath) => {
    try {
      await unlink(filePath)
    } catch (err) {
      throw new Error(`Failed to delete file: ${err.message}`)
    }
  })

  ipcMain.handle('fs:deleteDirectory', async (_event, dirPath) => {
    try {
      await rm(dirPath, { recursive: true, force: true })
    } catch (err) {
      throw new Error(`Failed to delete directory: ${err.message}`)
    }
  })

  ipcMain.handle('settings:get', async () => {
    return await loadSettings()
  })

  ipcMain.handle('settings:set', async (_event, settings) => {
    await saveSettings(settings)
    return settings
  })

  ipcMain.handle('fs:searchInDirectory', async (_event, rootPath, keyword) => {
    try {
      return await searchInDirectory(rootPath, keyword)
    } catch (err) {
      throw new Error(`Search failed: ${err.message}`)
    }
  })

  ipcMain.handle('shell:openExternal', async (_event, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) {
      await shell.openExternal(url)
    }
  })

  ipcMain.handle('lastFile:get', async (_event, dirPath) => {
    return await getLastFile(dirPath)
  })

  ipcMain.handle('lastFile:set', async (_event, dirPath, filePath) => {
    await saveLastFile(dirPath, filePath)
  })

  ipcMain.handle('editorViews:get', async (_event, rootPath) => {
    return await getEditorViews(rootPath)
  })

  ipcMain.handle('editorViews:set', async (_event, rootPath, viewsByFile) => {
    await saveEditorViews(rootPath, viewsByFile)
  })

  ipcMain.handle('fs:checkDirectoryEmpty', async (_event, dirPath) => {
    try {
      const entries = await readdir(dirPath)
      const nonHiddenEntries = entries.filter(name => !name.startsWith('.'))
      return nonHiddenEntries.length === 0
    } catch (err) {
      throw new Error(`Failed to check directory: ${err.message}`)
    }
  })

  ipcMain.handle('view:getZoomFactor', async (event) => {
    return event.sender.getZoomFactor()
  })

  ipcMain.handle('view:setZoomFactor', async (event, factor) => {
    const target = Number.isFinite(factor) ? clampZoomFactor(factor) : 1
    event.sender.setZoomFactor(target)
    return target
  })

  ipcMain.handle('view:zoomIn', async (event) => {
    const current = event.sender.getZoomFactor()
    const next = clampZoomFactor(current + ZOOM_STEP)
    event.sender.setZoomFactor(next)
    return next
  })

  ipcMain.handle('view:zoomOut', async (event) => {
    const current = event.sender.getZoomFactor()
    const next = clampZoomFactor(current - ZOOM_STEP)
    event.sender.setZoomFactor(next)
    return next
  })

  ipcMain.handle('view:resetZoom', async (event) => {
    event.sender.setZoomFactor(1)
    return 1
  })
}
