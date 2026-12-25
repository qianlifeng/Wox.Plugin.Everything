import { actionIcons } from "./actionIcons"
import fs from "fs/promises"
import path from "path"
import { Context, Plugin, PluginInitParams, PublicAPI, Query, RestoreQueryResultRequest, Result, WoxImage } from "@wox-launcher/wox-plugin"
import { configureEverythingSearch, disposeEverythingSearch, EverythingSearchTrace, incrementEverythingRunCount, searchEverything, startEverythingBackendRefresh } from "./everything/search"
import {
  DEFAULT_ENABLE_RUN_COUNT,
  DEFAULT_FOLDER_ORDER,
  DEFAULT_HIDE_RESULT_OMISSIONS,
  DEFAULT_SORT_ORDER,
  EVERYTHING_FOLDER_ORDER_VALUES,
  EVERYTHING_SORT_ORDER_VALUES,
  EverythingFolderOrder,
  EverythingSearchOptions,
  EverythingSearchResult,
  EverythingSortOrder
} from "./everything/types"
import { openContainingFolder, openPath, openWith } from "./open"

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 1000
const MAX_SCORE = 2147483647
const RESULT_LIMIT_SETTING_KEY = "result_limit"
const SORT_ORDER_SETTING_KEY = "sort_order"
const FOLDER_ORDER_SETTING_KEY = "folder_order"
const ENABLE_RUN_COUNT_SETTING_KEY = "enable_run_count"
const HIDE_RESULT_OMISSIONS_SETTING_KEY = "hide_result_omissions"
const SLOW_QUERY_LOG_MS = 150
const IMAGE_THUMBNAIL_EXTENSIONS = new Set([".avif", ".bmp", ".gif", ".heic", ".heif", ".ico", ".jpeg", ".jpg", ".png", ".svg", ".tif", ".tiff", ".webp"])

const VALID_SORT_ORDERS = new Set<string>(EVERYTHING_SORT_ORDER_VALUES)
const VALID_FOLDER_ORDERS = new Set<string>(EVERYTHING_FOLDER_ORDER_VALUES)

interface PluginDeps {
  searchEverything: (search: string, limit: number, trace?: EverythingSearchTrace, options?: EverythingSearchOptions) => Promise<EverythingSearchResult[]>
  incrementEverythingRunCount: (targetPath: string) => Promise<void>
  openPath: (targetPath: string) => Promise<void>
  openContainingFolder: (targetPath: string) => Promise<void>
  openWith: (targetPath: string) => Promise<void>
  browseInLauncher: (ctx: Context, queryText: string) => Promise<void>
  statPath: (targetPath: string) => Promise<{ isDirectory: boolean }>
  startEverythingBackendRefresh: () => void
  disposeEverythingSearch: () => void
}

export function parseResultLimit(raw: string | undefined | null): number {
  if (raw == null) {
    return DEFAULT_LIMIT
  }

  const parsed = Number.parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_LIMIT
  }

  return Math.min(parsed, MAX_LIMIT)
}

export function parseSortOrder(raw: string | undefined | null): EverythingSortOrder {
  if (raw == null) {
    return DEFAULT_SORT_ORDER
  }

  const trimmed = String(raw).trim()
  if (VALID_SORT_ORDERS.has(trimmed)) {
    return trimmed as EverythingSortOrder
  }

  return DEFAULT_SORT_ORDER
}

export function parseFolderOrder(raw: string | undefined | null): EverythingFolderOrder {
  if (raw == null) {
    return DEFAULT_FOLDER_ORDER
  }

  const trimmed = String(raw).trim()
  if (VALID_FOLDER_ORDERS.has(trimmed)) {
    return trimmed as EverythingFolderOrder
  }

  return DEFAULT_FOLDER_ORDER
}

export function parseBooleanSetting(raw: string | undefined | null, defaultValue: boolean): boolean {
  if (raw == null) {
    return defaultValue
  }

  const normalized = String(raw).trim().toLowerCase()
  if (normalized === "true" || normalized === "1") {
    return true
  }
  if (normalized === "false" || normalized === "0") {
    return false
  }

  return defaultValue
}

export function calculateResultScore(index: number, totalCount: number, runCount: number | undefined, enableRunCount: boolean, sortOrder: EverythingSortOrder): number {
  const baseScore = totalCount - index
  if (!enableRunCount || sortOrder === "run_count_asc" || !runCount || runCount <= 0) {
    return baseScore
  }

  return Math.min(MAX_SCORE, runCount * (totalCount + 1) + baseScore)
}

function createErrorResult(message: string): Result {
  return {
    Title: "i18n:search_error",
    SubTitle: message,
    Icon: {
      ImageType: "relative",
      ImageData: "images/app.png"
    },
    Actions: []
  }
}

function shouldUseImageThumbnail(filePath: string): boolean {
  return IMAGE_THUMBNAIL_EXTENSIONS.has(path.win32.extname(filePath).toLowerCase())
}

function createFileIcon(): WoxImage {
  return {
    ImageType: "emoji",
    ImageData: "📄"
  }
}

function createFolderIcon(): WoxImage {
  return {
    ImageType: "emoji",
    ImageData: "📁"
  }
}

export function folderBrowseQuery(targetPath: string, isDirectory: boolean): string {
  const folderPath = isDirectory ? targetPath : path.win32.dirname(targetPath)
  if (folderPath.endsWith("\\") || folderPath.endsWith("/")) {
    return folderPath
  }

  return `${folderPath}\\`
}

function createResultIcon(entry: EverythingSearchResult): WoxImage {
  if (entry.isDirectory) {
    return createFolderIcon()
  }

  if (!entry.isDirectory && shouldUseImageThumbnail(entry.path)) {
    return {
      ImageType: "absolute",
      ImageData: entry.path
    }
  }

  return createFileIcon()
}

async function logQueryDiagnostics(api: PublicAPI | undefined, ctx: Context, query: Query, elapsedMs: number, resultCount: number, trace: EverythingSearchTrace, errorMessage?: string): Promise<void> {
  if (!api) {
    return
  }

  const reason = errorMessage ? `error=${JSON.stringify(errorMessage)}` : `results=${resultCount}`
  const traceSummary = trace.events.length > 0 ? trace.events.join(" | ") : "none"
  const backend = trace.backend ?? "unknown"
  await api.Log(
    ctx,
    errorMessage ? "Error" : "Info",
    `Everything query diagnostics rawQuery=${JSON.stringify(query.RawQuery)} search=${JSON.stringify(query.Search)} searchLength=${query.Search.length} trigger=${JSON.stringify(query.TriggerKeyword ?? "")} command=${JSON.stringify(query.Command ?? "")} elapsed=${elapsedMs}ms backend=${backend} ${reason} trace=${traceSummary}`
  )
}

export function createPlugin(overrides: Partial<PluginDeps> = {}): Plugin {
  let api: PublicAPI | undefined
  let resultLimit = DEFAULT_LIMIT
  let sortOrder: EverythingSortOrder = DEFAULT_SORT_ORDER
  let folderOrder: EverythingFolderOrder = DEFAULT_FOLDER_ORDER
  let enableRunCount = DEFAULT_ENABLE_RUN_COUNT
  let hideResultOmissions = DEFAULT_HIDE_RESULT_OMISSIONS
  const deps: PluginDeps = {
    searchEverything,
    incrementEverythingRunCount,
    openPath,
    openContainingFolder,
    openWith,
    browseInLauncher: async (ctx: Context, queryText: string) => {
      if (!api) {
        throw new Error("Everything plugin is not initialized")
      }

      await api.ChangeQuery(ctx, {
        QueryType: "input",
        QueryText: queryText
      })
    },
    statPath: async (targetPath: string) => {
      const stats = await fs.stat(targetPath)
      return { isDirectory: stats.isDirectory() }
    },
    startEverythingBackendRefresh,
    disposeEverythingSearch,
    ...overrides
  }

  function buildSearchResult(entry: EverythingSearchResult, score: number): Result {
    return {
      Title: path.win32.basename(entry.path),
      SubTitle: entry.path,
      IdentityKey: entry.path,
      Restore: {
        Data: { path: entry.path },
        Dynamic: false
      },
      Score: score,
      Icon: createResultIcon(entry),
      Actions: [
        {
          Id: "open",
          Name: "i18n:open",
          Icon: actionIcons.open,
          IsDefault: true,
          ContextData: {
            path: entry.path
          },
          Action: async (actionCtx: Context, actionContext) => {
            const targetPath = actionContext.ContextData?.path || entry.path
            await deps.openPath(targetPath)
            if (enableRunCount) {
              try {
                await deps.incrementEverythingRunCount(targetPath)
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                await api?.Log(actionCtx, "Warning", `Failed to increment Everything run count for ${targetPath}: ${message}`)
              }
            }
          }
        },
        {
          Id: "browse-in-launcher",
          Name: entry.isDirectory ? "i18n:enter_folder" : "i18n:browse_containing_folder",
          Icon: actionIcons.browse,
          Hotkey: "shift+enter",
          PreventHideAfterAction: true,
          ContextData: {
            path: entry.path
          },
          Action: async (actionCtx: Context, actionContext) => {
            await deps.browseInLauncher(actionCtx, folderBrowseQuery(String(actionContext.ContextData?.path ?? entry.path), entry.isDirectory))
          }
        },
        {
          Id: "open-containing-folder",
          Name: "i18n:open_containing_folder",
          Icon: actionIcons.openContainingFolder,
          Hotkey: "ctrl+enter",
          ContextData: {
            path: entry.path
          },
          Action: async (_actionCtx: Context, actionContext) => {
            await deps.openContainingFolder(actionContext.ContextData?.path || entry.path)
          }
        },
        ...(!entry.isDirectory
          ? [
              {
                Id: "open-with",
                Name: "i18n:open_with",
                Icon: actionIcons.apps,
                ContextData: {
                  path: entry.path
                },
                Action: async (_actionCtx: Context, actionContext: { ContextData?: Record<string, string> }) => {
                  await deps.openWith(actionContext.ContextData?.path || entry.path)
                }
              }
            ]
          : [])
      ]
    }
  }

  return {
    init: async (ctx: Context, initParams: PluginInitParams) => {
      api = initParams.API
      configureEverythingSearch(initParams.PluginDirectory)
      deps.startEverythingBackendRefresh()

      try {
        const rawLimit = await api.GetSetting(ctx, RESULT_LIMIT_SETTING_KEY)
        resultLimit = parseResultLimit(rawLimit)
      } catch {
        resultLimit = DEFAULT_LIMIT
      }

      try {
        const rawSortOrder = await api.GetSetting(ctx, SORT_ORDER_SETTING_KEY)
        sortOrder = parseSortOrder(rawSortOrder)
      } catch {
        sortOrder = DEFAULT_SORT_ORDER
      }

      try {
        const rawFolderOrder = await api.GetSetting(ctx, FOLDER_ORDER_SETTING_KEY)
        folderOrder = parseFolderOrder(rawFolderOrder)
      } catch {
        folderOrder = DEFAULT_FOLDER_ORDER
      }

      try {
        const rawEnableRunCount = await api.GetSetting(ctx, ENABLE_RUN_COUNT_SETTING_KEY)
        enableRunCount = parseBooleanSetting(rawEnableRunCount, DEFAULT_ENABLE_RUN_COUNT)
      } catch {
        enableRunCount = DEFAULT_ENABLE_RUN_COUNT
      }

      try {
        const rawHideResultOmissions = await api.GetSetting(ctx, HIDE_RESULT_OMISSIONS_SETTING_KEY)
        hideResultOmissions = parseBooleanSetting(rawHideResultOmissions, DEFAULT_HIDE_RESULT_OMISSIONS)
      } catch {
        hideResultOmissions = DEFAULT_HIDE_RESULT_OMISSIONS
      }

      await api.OnSettingChanged(ctx, async (settingCtx: Context, key: string, value: string) => {
        if (key === RESULT_LIMIT_SETTING_KEY) {
          resultLimit = parseResultLimit(value)
          await api?.Log(settingCtx, "Info", `Everything result limit updated to ${resultLimit}`)
        } else if (key === SORT_ORDER_SETTING_KEY) {
          sortOrder = parseSortOrder(value)
          await api?.Log(settingCtx, "Info", `Everything sort order updated to ${sortOrder}`)
        } else if (key === FOLDER_ORDER_SETTING_KEY) {
          folderOrder = parseFolderOrder(value)
          await api?.Log(settingCtx, "Info", `Everything folder order updated to ${folderOrder}`)
        } else if (key === ENABLE_RUN_COUNT_SETTING_KEY) {
          enableRunCount = parseBooleanSetting(value, DEFAULT_ENABLE_RUN_COUNT)
          await api?.Log(settingCtx, "Info", `Everything run count enabled updated to ${enableRunCount}`)
        } else if (key === HIDE_RESULT_OMISSIONS_SETTING_KEY) {
          hideResultOmissions = parseBooleanSetting(value, DEFAULT_HIDE_RESULT_OMISSIONS)
          await api?.Log(settingCtx, "Info", `Everything hide result omissions updated to ${hideResultOmissions}`)
        }
      })

      await api.OnUnload(ctx, async (unloadCtx: Context) => {
        deps.disposeEverythingSearch()
        await api?.Log(unloadCtx, "Info", "Everything plugin unloaded")
      })
      await api.Log(
        ctx,
        "Info",
        `Everything plugin initialized resultLimit=${resultLimit} sortOrder=${sortOrder} folderOrder=${folderOrder} enableRunCount=${enableRunCount} hideResultOmissions=${hideResultOmissions}`
      )
    },

    query: async (ctx: Context, query: Query): Promise<Result[]> => {
      if (!query.Search.trim()) {
        return []
      }

      const trace: EverythingSearchTrace = { events: [] }
      const startedAt = Date.now()
      try {
        const entries = await deps.searchEverything(query.Search, resultLimit, trace, {
          sortOrder,
          folderOrder,
          enableRunCount,
          hideResultOmissions
        })
        const elapsedMs = Date.now() - startedAt
        if (elapsedMs >= SLOW_QUERY_LOG_MS || entries.length === 0) {
          await logQueryDiagnostics(api, ctx, query, elapsedMs, entries.length, trace)
        }
        return entries.map((entry: EverythingSearchResult, index: number) => buildSearchResult(entry, calculateResultScore(index, entries.length, entry.runCount, enableRunCount, sortOrder)))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const elapsedMs = Date.now() - startedAt
        if (api) {
          await logQueryDiagnostics(api, ctx, query, elapsedMs, 0, trace, message)
          await api.Log(ctx, "Error", message)
        }
        return [createErrorResult(message)]
      }
    },

    restoreQueryResult: async (_ctx: Context, request: RestoreQueryResultRequest): Promise<Result | null> => {
      const targetPath = String(request.Data?.path || request.IdentityKey || "").trim()
      if (!targetPath) {
        return null
      }

      try {
        const info = await deps.statPath(targetPath)
        return buildSearchResult({ path: targetPath, isDirectory: info.isDirectory }, 1)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code
        if (code === "ENOENT" || code === "ENOTDIR") {
          return null
        }
        throw error
      }
    }
  }
}

export const plugin = createPlugin()
