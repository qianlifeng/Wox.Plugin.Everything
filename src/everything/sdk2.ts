import koffi from "koffi"
import path from "path"
import { EverythingUnavailableError } from "./search"
import { DEFAULT_ENABLE_RUN_COUNT, DEFAULT_FOLDER_ORDER, DEFAULT_SORT_ORDER, EverythingSearchOptions, EverythingSearchResult, EverythingSortOrder } from "./types"

const EVERYTHING2_ERROR_IPC = 2
const EVERYTHING2_MAX_ALL = 0xffffffff
const EVERYTHING2_REQUEST_FILE_NAME = 0x00000001
const EVERYTHING2_REQUEST_PATH = 0x00000002
const EVERYTHING2_REQUEST_RUN_COUNT = 0x00000400
const MAX_PATH_CHARS = 32768

const EVERYTHING2_SORT_MAP: Record<EverythingSortOrder, number> = {
  name_asc: 1,
  name_desc: 2,
  path_asc: 3,
  path_desc: 4,
  size_asc: 5,
  size_desc: 6,
  extension_asc: 7,
  extension_desc: 8,
  type_name_asc: 9,
  type_name_desc: 10,
  date_created_asc: 11,
  date_created_desc: 12,
  date_modified_asc: 13,
  date_modified_desc: 14,
  attributes_asc: 15,
  attributes_desc: 16,
  file_list_filename_asc: 17,
  file_list_filename_desc: 18,
  run_count_asc: 19,
  run_count_desc: 20,
  date_recently_changed_asc: 21,
  date_recently_changed_desc: 22,
  date_accessed_asc: 23,
  date_accessed_desc: 24,
  date_run_asc: 25,
  date_run_desc: 26
}

interface Everything2Bindings {
  setSearch: (search: string) => void
  setMatchPath: (enabled: number) => void
  setMatchCase: (enabled: number) => void
  setMatchWholeWord: (enabled: number) => void
  setRegex: (enabled: number) => void
  setMax: (max: number) => void
  setOffset: (offset: number) => void
  setSort: (sortType: number) => void
  setRequestFlags: (flags: number) => void
  query: (waitForResults: number) => number
  getLastError: () => number
  getNumResults: () => number
  getResultFullPathName: (index: number, output: [string], outputLength: number) => number
  isFolderResult: (index: number) => number
  getResultRunCount: (index: number) => number
  incRunCountFromFileName: (filename: string) => number
}

interface Everything2Module {
  bindings: Everything2Bindings
  library: ReturnType<typeof koffi.load>
}

const sdk2BindingsCache = new Map<string, Everything2Module>()

function getBindings(dllPath: string): Everything2Bindings {
  const cachedModule = sdk2BindingsCache.get(dllPath)
  if (cachedModule) {
    return cachedModule.bindings
  }

  try {
    const library = koffi.load(dllPath)
    const bindings: Everything2Bindings = {
      setSearch: library.func("void __stdcall Everything_SetSearchW(const char16_t *search)"),
      setMatchPath: library.func("void __stdcall Everything_SetMatchPath(int enabled)"),
      setMatchCase: library.func("void __stdcall Everything_SetMatchCase(int enabled)"),
      setMatchWholeWord: library.func("void __stdcall Everything_SetMatchWholeWord(int enabled)"),
      setRegex: library.func("void __stdcall Everything_SetRegex(int enabled)"),
      setMax: library.func("void __stdcall Everything_SetMax(uint32_t max)"),
      setOffset: library.func("void __stdcall Everything_SetOffset(uint32_t offset)"),
      setSort: library.func("void __stdcall Everything_SetSort(uint32_t sortType)"),
      setRequestFlags: library.func("void __stdcall Everything_SetRequestFlags(uint32_t flags)"),
      query: library.func("int __stdcall Everything_QueryW(int waitForResults)"),
      getLastError: library.func("uint32_t __stdcall Everything_GetLastError(void)"),
      getNumResults: library.func("uint32_t __stdcall Everything_GetNumResults(void)"),
      getResultFullPathName: library.func("uint32_t __stdcall Everything_GetResultFullPathNameW(uint32_t index, _Out_ char16_t *output, uint32_t outputLength)"),
      isFolderResult: library.func("int __stdcall Everything_IsFolderResult(uint32_t index)"),
      getResultRunCount: library.func("uint32_t __stdcall Everything_GetResultRunCount(uint32_t index)"),
      incRunCountFromFileName: library.func("uint32_t __stdcall Everything_IncRunCountFromFileNameW(const char16_t *filename)")
    }
    sdk2BindingsCache.set(dllPath, { bindings, library })
    return bindings
  } catch (error) {
    throw new EverythingUnavailableError(`Everything 1.4 SDK is unavailable at ${dllPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function disposeSdk2(): void {
  for (const [dllPath, module] of Array.from(sdk2BindingsCache.entries())) {
    sdk2BindingsCache.delete(dllPath)
    module.library.unload()
  }
}

function createEverything2QueryError(lastError: number): Error {
  if (lastError === EVERYTHING2_ERROR_IPC) {
    return new EverythingUnavailableError("Everything 1.4 IPC is unavailable")
  }
  return new Error(`Everything 1.4 query failed (last_error=${lastError})`)
}

function getSdk2SortCode(sortOrder: EverythingSortOrder): number {
  return EVERYTHING2_SORT_MAP[sortOrder] ?? EVERYTHING2_SORT_MAP[DEFAULT_SORT_ORDER]
}

export function scopeSdk2SearchByType(search: string, qualifier: "file" | "folder"): string {
  const trimmed = search.trim()
  if (!trimmed) {
    return `${qualifier}:`
  }

  let depth = 0
  for (const ch of trimmed) {
    if (ch === "<") {
      depth += 1
    } else if (ch === ">" && --depth < 0) {
      return `${qualifier}: ${trimmed}`
    }
  }

  return depth === 0 ? `${qualifier}:<${trimmed}>` : `${qualifier}: ${trimmed}`
}

function configureEverything2Query(bindings: Everything2Bindings, search: string, limit: number, requestFlags: number, sortOrder: EverythingSortOrder): void {
  bindings.setMatchPath(0)
  bindings.setMatchCase(0)
  bindings.setMatchWholeWord(0)
  bindings.setRegex(0)
  bindings.setSearch(search)
  bindings.setOffset(0)
  bindings.setMax(limit > 0 ? limit : EVERYTHING2_MAX_ALL)
  bindings.setSort(getSdk2SortCode(sortOrder))
  bindings.setRequestFlags(requestFlags)
}

function executeSdk2Query(bindings: Everything2Bindings, search: string, limit: number, sortOrder: EverythingSortOrder, includeRunCount: boolean): EverythingSearchResult[] {
  const requestFlags = EVERYTHING2_REQUEST_FILE_NAME | EVERYTHING2_REQUEST_PATH | (includeRunCount ? EVERYTHING2_REQUEST_RUN_COUNT : 0)
  configureEverything2Query(bindings, search, limit, requestFlags, sortOrder)

  const ok = bindings.query(1)
  if (!ok) {
    throw createEverything2QueryError(bindings.getLastError())
  }

  const results: EverythingSearchResult[] = []
  const count = bindings.getNumResults()
  const resultCount = limit > 0 ? Math.min(count, limit) : count

  for (let index = 0; index < resultCount; index += 1) {
    const output: [string] = ["\0".repeat(MAX_PATH_CHARS)]
    bindings.getResultFullPathName(index, output, MAX_PATH_CHARS)
    const filePath = output[0].replace(/\0+$/, "")
    if (!filePath) {
      continue
    }

    const entry: EverythingSearchResult = {
      path: filePath,
      isDirectory: bindings.isFolderResult(index) !== 0
    }
    if (includeRunCount) {
      entry.runCount = bindings.getResultRunCount(index)
    }

    results.push(entry)
  }

  return results
}

export async function probeSdk2(nativeDirectory: string): Promise<boolean> {
  const dllPath = path.join(nativeDirectory, "Everything64.dll")

  try {
    const bindings = getBindings(dllPath)
    configureEverything2Query(bindings, "", 1, EVERYTHING2_REQUEST_FILE_NAME | EVERYTHING2_REQUEST_PATH, DEFAULT_SORT_ORDER)

    const ok = bindings.query(1)
    if (!ok) {
      const error = createEverything2QueryError(bindings.getLastError())
      if (error instanceof EverythingUnavailableError) {
        return false
      }
      throw error
    }

    return true
  } catch (error) {
    if (error instanceof EverythingUnavailableError) {
      return false
    }
    throw error
  }
}

export async function searchWithSdk2(nativeDirectory: string, search: string, limit: number, options?: EverythingSearchOptions): Promise<EverythingSearchResult[]> {
  const dllPath = path.join(nativeDirectory, "Everything64.dll")
  const bindings = getBindings(dllPath)
  const sortOrder = options?.sortOrder ?? DEFAULT_SORT_ORDER
  const folderOrder = options?.folderOrder ?? DEFAULT_FOLDER_ORDER
  const enableRunCount = options?.enableRunCount ?? DEFAULT_ENABLE_RUN_COUNT
  const includeRunCount = enableRunCount || sortOrder === "run_count_asc" || sortOrder === "run_count_desc"

  if (folderOrder === "folders_first" || folderOrder === "files_first") {
    const primaryQualifier = folderOrder === "folders_first" ? "folder" : "file"
    const secondaryQualifier = folderOrder === "folders_first" ? "file" : "folder"

    const primaryResults = executeSdk2Query(bindings, scopeSdk2SearchByType(search, primaryQualifier), limit, sortOrder, includeRunCount)
    if (limit > 0 && primaryResults.length >= limit) {
      return primaryResults.slice(0, limit)
    }

    const remainingLimit = limit > 0 ? limit - primaryResults.length : 0
    const secondaryResults = executeSdk2Query(bindings, scopeSdk2SearchByType(search, secondaryQualifier), remainingLimit, sortOrder, includeRunCount)
    return [...primaryResults, ...secondaryResults]
  }

  return executeSdk2Query(bindings, search, limit, sortOrder, includeRunCount)
}

export async function incrementRunCountWithSdk2(nativeDirectory: string, targetPath: string): Promise<void> {
  const dllPath = path.join(nativeDirectory, "Everything64.dll")
  const bindings = getBindings(dllPath)
  const nextCount = bindings.incRunCountFromFileName(targetPath)
  if (nextCount === 0) {
    const lastError = bindings.getLastError()
    if (lastError === EVERYTHING2_ERROR_IPC) {
      throw new EverythingUnavailableError("Everything 1.4 IPC is unavailable")
    }
  }
}
