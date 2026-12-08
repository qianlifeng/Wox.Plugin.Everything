import { Context, Plugin, PluginInitParams, Query, Result, WoxImage } from "@wox-launcher/wox-plugin"
import { calculateResultScore, createPlugin, folderBrowseQuery, parseBooleanSetting, parseFolderOrder, parseResultLimit, parseSortOrder } from "../index"

function createQuery(search: string): Query {
  return {
    Id: "1",
    Env: { ActiveWindowTitle: "", ActiveWindowPid: 0, ActiveBrowserUrl: "", ActiveWindowIcon: {} as WoxImage },
    RawQuery: `e ${search}`,
    Selection: { Type: "text", Text: "", FilePaths: [] },
    Type: "input",
    Search: search,
    TriggerKeyword: "e",
    Command: "",
    IsGlobalQuery(): boolean {
      return false
    }
  } as Query
}

function createApi(overrides: Record<string, unknown> = {}) {
  return {
    Log: jest.fn().mockResolvedValue(undefined),
    OnUnload: jest.fn().mockResolvedValue(undefined),
    GetSetting: jest.fn().mockResolvedValue("30"),
    OnSettingChanged: jest.fn().mockResolvedValue(undefined),
    ...overrides
  }
}

async function queryResults(plugin: Plugin, ctx: Context, search: string): Promise<Result[]> {
  const result = await plugin.query(ctx, createQuery(search))
  return Array.isArray(result) ? result : result.Results
}

describe("folderBrowseQuery", () => {
  test("keeps a trailing separator and adds one when missing", () => {
    expect(folderBrowseQuery("C:\\Projects", true)).toBe("C:\\Projects\\")
    expect(folderBrowseQuery("C:\\Projects\\", true)).toBe("C:\\Projects\\")
    expect(folderBrowseQuery("C:\\", true)).toBe("C:\\")
    expect(folderBrowseQuery("\\\\server\\share", true)).toBe("\\\\server\\share\\")
  })

  test("browses a file from its parent directory", () => {
    expect(folderBrowseQuery("C:\\Docs\\file.txt", false)).toBe("C:\\Docs\\")
    expect(folderBrowseQuery("C:\\file.txt", false)).toBe("C:\\")
  })
})

describe("parseResultLimit", () => {
  test("parses valid limits and clamps extremes", () => {
    expect(parseResultLimit("50")).toBe(50)
    expect(parseResultLimit("1")).toBe(1)
    expect(parseResultLimit("1000")).toBe(1000)
    expect(parseResultLimit("1001")).toBe(1000)
    expect(parseResultLimit("0")).toBe(30)
    expect(parseResultLimit("-5")).toBe(30)
    expect(parseResultLimit("abc")).toBe(30)
    expect(parseResultLimit("")).toBe(30)
    expect(parseResultLimit(undefined)).toBe(30)
  })
})

describe("parseSortOrder", () => {
  test("parses valid sort orders and falls back to name_asc", () => {
    expect(parseSortOrder("date_modified_desc")).toBe("date_modified_desc")
    expect(parseSortOrder("size_asc")).toBe("size_asc")
    expect(parseSortOrder("  run_count_desc  ")).toBe("run_count_desc")
    expect(parseSortOrder("invalid")).toBe("name_asc")
    expect(parseSortOrder("")).toBe("name_asc")
    expect(parseSortOrder(undefined)).toBe("name_asc")
  })
})

describe("parseFolderOrder", () => {
  test("parses valid folder orders and falls back to default", () => {
    expect(parseFolderOrder("folders_first")).toBe("folders_first")
    expect(parseFolderOrder("files_first")).toBe("files_first")
    expect(parseFolderOrder("mix")).toBe("mix")
    expect(parseFolderOrder("default")).toBe("default")
    expect(parseFolderOrder("invalid")).toBe("default")
    expect(parseFolderOrder(undefined)).toBe("default")
  })
})

describe("parseBooleanSetting", () => {
  test("parses true/false strings and falls back to default", () => {
    expect(parseBooleanSetting("true", false)).toBe(true)
    expect(parseBooleanSetting("TRUE", false)).toBe(true)
    expect(parseBooleanSetting("1", false)).toBe(true)
    expect(parseBooleanSetting("false", true)).toBe(false)
    expect(parseBooleanSetting("0", true)).toBe(false)
    expect(parseBooleanSetting("", true)).toBe(true)
    expect(parseBooleanSetting("invalid", false)).toBe(false)
    expect(parseBooleanSetting(undefined, true)).toBe(true)
  })
})

describe("calculateResultScore", () => {
  test("boosts items with positive run counts when enabled unless sorting run_count_asc", () => {
    expect(calculateResultScore(0, 10, 0, true, "name_asc")).toBe(10)
    expect(calculateResultScore(5, 10, 2, true, "name_asc")).toBeGreaterThan(calculateResultScore(0, 10, 0, true, "name_asc"))
    expect(calculateResultScore(5, 10, 2, false, "name_asc")).toBe(5)
    expect(calculateResultScore(5, 10, 2, true, "run_count_asc")).toBe(5)
  })
})

describe("Everything plugin", () => {
  test("disposes loaded libraries on unload", async () => {
    const startEverythingBackendRefresh = jest.fn()
    const disposeEverythingSearch = jest.fn()
    const onUnload = jest.fn()
    const currentPlugin = createPlugin({
      startEverythingBackendRefresh,
      disposeEverythingSearch
    })
    const ctx = {} as Context
    const api = createApi({
      OnUnload: jest.fn().mockImplementation(async (_ctx, callback) => {
        onUnload.mockImplementation(callback)
      })
    })

    await currentPlugin.init(ctx, {
      API: api as never,
      PluginDirectory: "C:\\Plugins\\Everything"
    } as unknown as PluginInitParams)

    expect(startEverythingBackendRefresh).toHaveBeenCalled()
    expect(api.OnUnload).toHaveBeenCalled()
    expect(api.GetSetting).toHaveBeenCalledWith(ctx, "result_limit")
    expect(api.OnSettingChanged).toHaveBeenCalled()

    await onUnload(ctx)

    expect(disposeEverythingSearch).toHaveBeenCalled()
  })

  test("returns empty results for empty search", async () => {
    const searchEverything = jest.fn()
    const openPath = jest.fn()
    const currentPlugin = createPlugin({ searchEverything, openPath })
    const ctx = {} as Context

    const results = await queryResults(currentPlugin, ctx, "")

    expect(results).toEqual([])
    expect(searchEverything).not.toHaveBeenCalled()
    expect(openPath).not.toHaveBeenCalled()
  })

  test("maps search results and opens selected path", async () => {
    const searchEverything = jest.fn().mockResolvedValue([
      { path: "C:\\Docs\\file.txt", isDirectory: false },
      { path: "C:\\Docs\\Folder", isDirectory: true },
      { path: "C:\\Docs\\photo.jpg", isDirectory: false }
    ])
    const openPath = jest.fn().mockResolvedValue(undefined)
    const openContainingFolder = jest.fn().mockResolvedValue(undefined)
    const incrementEverythingRunCount = jest.fn().mockResolvedValue(undefined)
    const currentPlugin = createPlugin({ searchEverything, openPath, openContainingFolder, incrementEverythingRunCount })
    const ctx = {} as Context

    const results = await queryResults(currentPlugin, ctx, "file")

    expect(searchEverything).toHaveBeenCalledWith("file", 30, expect.objectContaining({ events: [] }), {
      sortOrder: "name_asc",
      folderOrder: "default",
      enableRunCount: true,
      hideResultOmissions: true
    })
    expect(results).toHaveLength(3)
    expect(results[0]?.Title).toBe("file.txt")
    expect(results[0]?.SubTitle).toBe("C:\\Docs\\file.txt")
    expect(results[0]?.IdentityKey).toBe("C:\\Docs\\file.txt")
    expect(results[0]?.Restore).toEqual({
      Data: { path: "C:\\Docs\\file.txt" },
      Dynamic: false
    })
    expect(results[0]?.Score).toBeGreaterThan(results[1]?.Score ?? 0)
    expect(results[0]?.Icon).toEqual({
      ImageType: "emoji",
      ImageData: "📄"
    })
    expect(results[0]?.Actions?.[0]?.Name).toBe("i18n:open")
    expect(results[0]?.Actions?.[0]?.IsDefault).toBe(true)
    expect(results[1]?.Title).toBe("Folder")
    expect(results[1]?.SubTitle).toBe("C:\\Docs\\Folder")
    expect(results[1]?.Icon).toEqual({
      ImageType: "emoji",
      ImageData: "📁"
    })
    expect(results[2]?.Title).toBe("photo.jpg")
    expect(results[2]?.Icon).toEqual({
      ImageType: "absolute",
      ImageData: "C:\\Docs\\photo.jpg"
    })

    const openAction = results[0]?.Actions?.[0]
    if (!openAction || !("Action" in openAction)) {
      throw new Error("expected execute action")
    }

    await openAction.Action(ctx, {
      ResultId: "1",
      ResultActionId: openAction.Id ?? "open",
      ContextData: openAction.ContextData ?? {}
    })

    expect(openPath).toHaveBeenCalledWith("C:\\Docs\\file.txt")
    expect(incrementEverythingRunCount).toHaveBeenCalledWith("C:\\Docs\\file.txt")

    const openContainingFolderAction = results[0]?.Actions?.find(action => action.Hotkey?.toLowerCase() === "ctrl+enter")
    if (!openContainingFolderAction || !("Action" in openContainingFolderAction)) {
      throw new Error("expected open containing folder action")
    }

    await openContainingFolderAction.Action(ctx, {
      ResultId: "1",
      ResultActionId: openContainingFolderAction.Id ?? "open-containing-folder",
      ContextData: openContainingFolderAction.ContextData ?? {}
    })

    expect(openContainingFolderAction.Name).toBe("i18n:open_containing_folder")
    expect(openContainingFolder).toHaveBeenCalledWith("C:\\Docs\\file.txt")
  })

  test("exposes Open with action for files only", async () => {
    const searchEverything = jest.fn().mockResolvedValue([
      { path: "C:\\Docs\\file.txt", isDirectory: false },
      { path: "C:\\Docs\\Folder", isDirectory: true }
    ])
    const openWith = jest.fn().mockResolvedValue(undefined)
    const currentPlugin = createPlugin({
      searchEverything,
      openPath: jest.fn(),
      openContainingFolder: jest.fn(),
      openWith
    })
    const ctx = {} as Context

    const results = await queryResults(currentPlugin, ctx, "docs")
    const fileOpenWith = results[0]?.Actions?.find(action => action.Id === "open-with")
    const folderOpenWith = results[1]?.Actions?.find(action => action.Id === "open-with")

    expect(fileOpenWith?.Name).toBe("i18n:open_with")
    expect(folderOpenWith).toBeUndefined()

    if (!fileOpenWith || !("Action" in fileOpenWith)) {
      throw new Error("expected open-with action")
    }

    await fileOpenWith.Action(ctx, {
      ResultId: "1",
      ResultActionId: "open-with",
      ContextData: fileOpenWith.ContextData ?? {}
    })

    expect(openWith).toHaveBeenCalledWith("C:\\Docs\\file.txt")
  })

  test("shift+enter browses the folder or a file's parent inside the launcher", async () => {
    const searchEverything = jest.fn().mockResolvedValue([
      { path: "C:\\Docs\\file.txt", isDirectory: false },
      { path: "C:\\Docs\\Folder", isDirectory: true }
    ])
    const browseInLauncher = jest.fn().mockResolvedValue(undefined)
    const currentPlugin = createPlugin({
      searchEverything,
      openPath: jest.fn(),
      openContainingFolder: jest.fn(),
      browseInLauncher
    })
    const ctx = {} as Context

    const results = await queryResults(currentPlugin, ctx, "docs")
    const fileBrowseAction = results[0]?.Actions?.find(action => action.Hotkey?.toLowerCase() === "shift+enter")
    const folderBrowseAction = results[1]?.Actions?.find(action => action.Hotkey?.toLowerCase() === "shift+enter")
    if (!fileBrowseAction || !("Action" in fileBrowseAction) || !folderBrowseAction || !("Action" in folderBrowseAction)) {
      throw new Error("expected browse actions")
    }

    expect(fileBrowseAction.Name).toBe("i18n:browse_containing_folder")
    expect(fileBrowseAction.PreventHideAfterAction).toBe(true)
    expect(folderBrowseAction.Name).toBe("i18n:enter_folder")
    expect(folderBrowseAction.PreventHideAfterAction).toBe(true)

    await fileBrowseAction.Action(ctx, {
      ResultId: "1",
      ResultActionId: fileBrowseAction.Id ?? "browse-in-launcher",
      ContextData: fileBrowseAction.ContextData ?? {}
    })
    await folderBrowseAction.Action(ctx, {
      ResultId: "2",
      ResultActionId: folderBrowseAction.Id ?? "browse-in-launcher",
      ContextData: folderBrowseAction.ContextData ?? {}
    })

    expect(browseInLauncher).toHaveBeenNthCalledWith(1, ctx, "C:\\Docs\\")
    expect(browseInLauncher).toHaveBeenNthCalledWith(2, ctx, "C:\\Docs\\Folder\\")
  })

  test("uses configured result limit, sort order, and folder order from settings", async () => {
    const searchEverything = jest.fn().mockResolvedValue([])
    let settingChanged: ((ctx: Context, key: string, value: string) => Promise<void>) | undefined
    const currentPlugin = createPlugin({
      searchEverything,
      openPath: jest.fn(),
      startEverythingBackendRefresh: jest.fn(),
      disposeEverythingSearch: jest.fn()
    })
    const ctx = {} as Context
    const api = createApi({
      GetSetting: jest.fn().mockImplementation(async (_ctx: Context, key: string) => {
        if (key === "result_limit") {
          return "100"
        }
        if (key === "sort_order") {
          return "date_modified_desc"
        }
        if (key === "folder_order") {
          return "files_first"
        }
        if (key === "enable_run_count") {
          return "false"
        }
        if (key === "hide_result_omissions") {
          return "false"
        }
        return ""
      }),
      OnSettingChanged: jest.fn().mockImplementation(async (_ctx, callback) => {
        settingChanged = callback
      })
    })

    await currentPlugin.init(ctx, {
      API: api as never,
      PluginDirectory: "C:\\Plugins\\Everything"
    } as unknown as PluginInitParams)

    await queryResults(currentPlugin, ctx, "readme")
    expect(searchEverything).toHaveBeenCalledWith("readme", 100, expect.objectContaining({ events: [] }), {
      sortOrder: "date_modified_desc",
      folderOrder: "files_first",
      enableRunCount: false,
      hideResultOmissions: false
    })

    if (!settingChanged) {
      throw new Error("expected setting changed callback")
    }
    await settingChanged(ctx, "result_limit", "200")
    await settingChanged(ctx, "sort_order", "size_desc")
    await settingChanged(ctx, "folder_order", "folders_first")
    await settingChanged(ctx, "enable_run_count", "true")
    await settingChanged(ctx, "hide_result_omissions", "true")
    searchEverything.mockClear()

    await queryResults(currentPlugin, ctx, "readme")
    expect(searchEverything).toHaveBeenCalledWith("readme", 200, expect.objectContaining({ events: [] }), {
      sortOrder: "size_desc",
      folderOrder: "folders_first",
      enableRunCount: true,
      hideResultOmissions: true
    })
  })

  test("logs diagnostics when Everything returns no results", async () => {
    const searchEverything = jest.fn().mockResolvedValue([])
    const currentPlugin = createPlugin({
      searchEverything,
      openPath: jest.fn(),
      startEverythingBackendRefresh: jest.fn(),
      disposeEverythingSearch: jest.fn()
    })
    const ctx = {} as Context
    const api = createApi()

    await currentPlugin.init(ctx, {
      API: api as never,
      PluginDirectory: "C:\\Plugins\\Everything"
    } as unknown as PluginInitParams)
    api.Log.mockClear()

    await queryResults(currentPlugin, ctx, "test data")

    expect(api.Log).toHaveBeenCalledWith(ctx, "Info", expect.stringContaining('rawQuery="e test data" search="test data" searchLength=9'))
    expect(api.Log).toHaveBeenCalledWith(ctx, "Info", expect.stringContaining('trigger="e" command=""'))
    expect(api.Log).toHaveBeenCalledWith(ctx, "Info", expect.stringContaining("results=0"))
  })

  test("returns an explanatory error result when Everything is unavailable", async () => {
    const searchEverything = jest.fn().mockRejectedValue(new Error("Everything unavailable"))
    const currentPlugin = createPlugin({ searchEverything, openPath: jest.fn() })
    const ctx = {} as Context

    const results = await queryResults(currentPlugin, ctx, "file")

    expect(results).toHaveLength(1)
    expect(results[0]?.Title).toBe("i18n:search_error")
    expect(results[0]?.SubTitle).toContain("Everything unavailable")
    expect(results[0]?.Restore).toBeUndefined()
  })

  test("restores existing files and folders, removes deleted paths, and throws on transient stat failures", async () => {
    const statPath = jest.fn().mockImplementation(async (targetPath: string) => {
      if (targetPath === "C:\\Docs\\photo.png") {
        return { isDirectory: false }
      }
      if (targetPath === "C:\\Docs\\Folder") {
        return { isDirectory: true }
      }
      if (targetPath === "C:\\Docs\\deleted.txt") {
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" })
      }
      throw Object.assign(new Error("EACCES"), { code: "EACCES" })
    })
    const openPath = jest.fn().mockResolvedValue(undefined)
    const currentPlugin = createPlugin({ statPath, openPath })
    const ctx = {} as Context
    const env = createQuery("").Env

    const fileResult = await currentPlugin.restoreQueryResult?.(ctx, {
      IdentityKey: "C:\\Docs\\photo.png",
      Data: { path: "C:\\Docs\\photo.png" },
      Title: "photo.png",
      SubTitle: "C:\\Docs\\photo.png",
      Icon: { ImageType: "absolute", ImageData: "C:\\Docs\\photo.png" },
      Env: env
    })
    expect(fileResult?.Title).toBe("photo.png")
    expect(fileResult?.IdentityKey).toBe("C:\\Docs\\photo.png")
    expect(fileResult?.Icon).toEqual({ ImageType: "absolute", ImageData: "C:\\Docs\\photo.png" })
    expect(fileResult?.Restore).toEqual({ Data: { path: "C:\\Docs\\photo.png" }, Dynamic: false })
    expect(fileResult?.Actions?.some(action => action.Id === "open-with")).toBe(true)

    const folderResult = await currentPlugin.restoreQueryResult?.(ctx, {
      IdentityKey: "C:\\Docs\\Folder",
      Data: { path: "C:\\Docs\\Folder" },
      Title: "Folder",
      SubTitle: "C:\\Docs\\Folder",
      Icon: { ImageType: "emoji", ImageData: "📁" },
      Env: env
    })
    expect(folderResult?.Title).toBe("Folder")
    expect(folderResult?.Icon).toEqual({ ImageType: "emoji", ImageData: "📁" })
    expect(folderResult?.Actions?.some(action => action.Id === "open-with")).toBe(false)

    expect(
      await currentPlugin.restoreQueryResult?.(ctx, {
        IdentityKey: "C:\\Docs\\deleted.txt",
        Data: { path: "C:\\Docs\\deleted.txt" },
        Title: "",
        SubTitle: "",
        Icon: { ImageType: "emoji", ImageData: "📄" },
        Env: env
      })
    ).toBeNull()

    await expect(
      currentPlugin.restoreQueryResult?.(ctx, {
        IdentityKey: "C:\\Docs\\locked.txt",
        Data: { path: "C:\\Docs\\locked.txt" },
        Title: "",
        SubTitle: "",
        Icon: { ImageType: "emoji", ImageData: "📄" },
        Env: env
      })
    ).rejects.toThrow("EACCES")
  })
})
