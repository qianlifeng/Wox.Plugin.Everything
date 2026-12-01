import koffi from "koffi"
import path from "path"
import { EverythingUnavailableError } from "./search"
import { DEFAULT_ENABLE_RUN_COUNT, DEFAULT_FOLDER_ORDER, DEFAULT_HIDE_RESULT_OMISSIONS, DEFAULT_SORT_ORDER, EverythingSearchOptions, EverythingSearchResult, EverythingSortOrder } from "./types"

const EVERYTHING3_PROPERTY_ID_NAME = 0
const EVERYTHING3_PROPERTY_ID_PATH = 1
const EVERYTHING3_PROPERTY_ID_SIZE = 2
const EVERYTHING3_PROPERTY_ID_EXTENSION = 3
const EVERYTHING3_PROPERTY_ID_TYPE = 4
const EVERYTHING3_PROPERTY_ID_DATE_MODIFIED = 5
const EVERYTHING3_PROPERTY_ID_DATE_CREATED = 6
const EVERYTHING3_PROPERTY_ID_DATE_ACCESSED = 7
const EVERYTHING3_PROPERTY_ID_ATTRIBUTES = 8
const EVERYTHING3_PROPERTY_ID_DATE_RECENTLY_CHANGED = 9
const EVERYTHING3_PROPERTY_ID_RUN_COUNT = 10
const EVERYTHING3_PROPERTY_ID_DATE_RUN = 11
const EVERYTHING3_PROPERTY_ID_FILE_LIST_NAME = 12
const EVERYTHING3_PROPERTY_ID_PATH_AND_NAME = 240

const EVERYTHING3_SEARCH_FOLDERS_FIRST_ASCENDING = 0
const EVERYTHING3_SEARCH_FOLDERS_FIRST_ALWAYS = 1
const EVERYTHING3_SEARCH_FOLDERS_FIRST_NEVER = 2

const MAX_PATH_CHARS = 32768

interface Sdk3SortSpec {
  propertyId: number
  ascending: boolean
}

const EVERYTHING3_SORT_MAP: Record<EverythingSortOrder, Sdk3SortSpec> = {
  name_asc: { propertyId: EVERYTHING3_PROPERTY_ID_NAME, ascending: true },
  name_desc: { propertyId: EVERYTHING3_PROPERTY_ID_NAME, ascending: false },
  path_asc: { propertyId: EVERYTHING3_PROPERTY_ID_PATH, ascending: true },
  path_desc: { propertyId: EVERYTHING3_PROPERTY_ID_PATH, ascending: false },
  size_asc: { propertyId: EVERYTHING3_PROPERTY_ID_SIZE, ascending: true },
  size_desc: { propertyId: EVERYTHING3_PROPERTY_ID_SIZE, ascending: false },
  extension_asc: { propertyId: EVERYTHING3_PROPERTY_ID_EXTENSION, ascending: true },
  extension_desc: { propertyId: EVERYTHING3_PROPERTY_ID_EXTENSION, ascending: false },
  type_name_asc: { propertyId: EVERYTHING3_PROPERTY_ID_TYPE, ascending: true },
  type_name_desc: { propertyId: EVERYTHING3_PROPERTY_ID_TYPE, ascending: false },
  date_created_asc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_CREATED, ascending: true },
  date_created_desc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_CREATED, ascending: false },
  date_modified_asc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_MODIFIED, ascending: true },
  date_modified_desc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_MODIFIED, ascending: false },
  attributes_asc: { propertyId: EVERYTHING3_PROPERTY_ID_ATTRIBUTES, ascending: true },
  attributes_desc: { propertyId: EVERYTHING3_PROPERTY_ID_ATTRIBUTES, ascending: false },
  file_list_filename_asc: { propertyId: EVERYTHING3_PROPERTY_ID_FILE_LIST_NAME, ascending: true },
  file_list_filename_desc: { propertyId: EVERYTHING3_PROPERTY_ID_FILE_LIST_NAME, ascending: false },
  run_count_asc: { propertyId: EVERYTHING3_PROPERTY_ID_RUN_COUNT, ascending: true },
  run_count_desc: { propertyId: EVERYTHING3_PROPERTY_ID_RUN_COUNT, ascending: false },
  date_recently_changed_asc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_RECENTLY_CHANGED, ascending: true },
  date_recently_changed_desc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_RECENTLY_CHANGED, ascending: false },
  date_accessed_asc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_ACCESSED, ascending: true },
  date_accessed_desc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_ACCESSED, ascending: false },
  date_run_asc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_RUN, ascending: true },
  date_run_desc: { propertyId: EVERYTHING3_PROPERTY_ID_DATE_RUN, ascending: false }
}

interface Everything3Bindings {
  connect: (instanceName: string | null) => unknown
  destroyClient: (client: unknown) => void
  createSearchState: () => unknown
  destroySearchState: (searchState: unknown) => void
  setSearchMatchCase: (searchState: unknown, enabled: number) => void
  setSearchMatchWholeWords: (searchState: unknown, enabled: number) => void
  setSearchMatchPath: (searchState: unknown, enabled: number) => void
  setSearchHideResultOmissions: (searchState: unknown, hide: number) => number
  setSearchText: (searchState: unknown, text: string) => void
  setSearchViewportCount: (searchState: unknown, count: number) => void
  addSearchSort: (searchState: unknown, propertyId: number, ascending: number) => number
  setSearchFoldersFirst: (searchState: unknown, foldersFirstType: number) => number
  setSearchSortMix: (searchState: unknown, mix: number) => number
  addSearchPropertyRequest: (searchState: unknown, propertyId: number) => void
  search: (client: unknown, searchState: unknown) => unknown
  destroyResultList: (resultList: unknown) => void
  getResultListViewportCount: (resultList: unknown) => number
  isFolderResult: (resultList: unknown, index: number) => boolean
  getResultFullPathName: (resultList: unknown, index: number, output: [string], outputLength: number) => number
  getResultRunCount: (resultList: unknown, index: number) => number
  incRunCountFromFilename: (client: unknown, filename: string) => number
}

interface Everything3Module {
  bindings: Everything3Bindings
  library: ReturnType<typeof koffi.load>
}

const sdk3BindingsCache = new Map<string, Everything3Module>()
const sdk3ClientCache = new Map<string, unknown>()

function isNullPointer(value: unknown): boolean {
  return value === null || value === undefined || value === 0
}

function connectSdk3Client(bindings: Everything3Bindings): unknown {
  return bindings.connect(null) || bindings.connect("1.5a")
}

function getCachedSdk3Client(dllPath: string, bindings: Everything3Bindings): unknown {
  const cachedClient = sdk3ClientCache.get(dllPath)
  if (!isNullPointer(cachedClient)) {
    return cachedClient
  }

  const client = connectSdk3Client(bindings)
  if (!isNullPointer(client)) {
    sdk3ClientCache.set(dllPath, client)
  }

  return client
}

function resetCachedSdk3Client(dllPath: string, bindings: Everything3Bindings): void {
  const cachedClient = sdk3ClientCache.get(dllPath)
  if (!isNullPointer(cachedClient)) {
    bindings.destroyClient(cachedClient)
  }
  sdk3ClientCache.delete(dllPath)
}

function getBindings(dllPath: string): Everything3Bindings {
  const cachedModule = sdk3BindingsCache.get(dllPath)
  if (cachedModule) {
    return cachedModule.bindings
  }

  try {
    const library = koffi.load(dllPath)
    const bindings: Everything3Bindings = {
      connect: library.func("void * __stdcall Everything3_ConnectW(const char16_t *instanceName)"),
      destroyClient: library.func("void __stdcall Everything3_DestroyClient(void *client)"),
      createSearchState: library.func("void * __stdcall Everything3_CreateSearchState(void)"),
      destroySearchState: library.func("void __stdcall Everything3_DestroySearchState(void *searchState)"),
      setSearchMatchCase: library.func("void __stdcall Everything3_SetSearchMatchCase(void *searchState, int enabled)"),
      setSearchMatchWholeWords: library.func("void __stdcall Everything3_SetSearchMatchWholeWords(void *searchState, int enabled)"),
      setSearchMatchPath: library.func("void __stdcall Everything3_SetSearchMatchPath(void *searchState, int enabled)"),
      setSearchHideResultOmissions: library.func("int __stdcall Everything3_SetSearchHideResultOmissions(void *searchState, int hide)"),
      setSearchText: library.func("void __stdcall Everything3_SetSearchTextW(void *searchState, const char16_t *text)"),
      setSearchViewportCount: library.func("void __stdcall Everything3_SetSearchViewportCount(void *searchState, int count)"),
      addSearchSort: library.func("int __stdcall Everything3_AddSearchSort(void *searchState, uint32_t propertyId, int ascending)"),
      setSearchFoldersFirst: library.func("int __stdcall Everything3_SetSearchFoldersFirst(void *searchState, uint32_t foldersFirstType)"),
      setSearchSortMix: library.func("int __stdcall Everything3_SetSearchSortMix(void *searchState, int mix)"),
      addSearchPropertyRequest: library.func("void __stdcall Everything3_AddSearchPropertyRequest(void *searchState, int propertyId)"),
      search: library.func("void * __stdcall Everything3_Search(void *client, void *searchState)"),
      destroyResultList: library.func("void __stdcall Everything3_DestroyResultList(void *resultList)"),
      getResultListViewportCount: library.func("int __stdcall Everything3_GetResultListViewportCount(void *resultList)"),
      isFolderResult: library.func("bool __stdcall Everything3_IsFolderResult(void *resultList, int index)"),
      getResultFullPathName: library.func("int __stdcall Everything3_GetResultFullPathNameW(void *resultList, int index, _Out_ char16_t *output, int outputLength)"),
      getResultRunCount: library.func("uint32_t __stdcall Everything3_GetResultRunCount(void *resultList, int index)"),
      incRunCountFromFilename: library.func("uint32_t __stdcall Everything3_IncRunCountFromFilenameW(void *client, const char16_t *filename)")
    }
    sdk3BindingsCache.set(dllPath, { bindings, library })
    return bindings
  } catch (error) {
    throw new EverythingUnavailableError(`Everything 1.5 SDK is unavailable at ${dllPath}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

export function disposeSdk3(): void {
  for (const [dllPath, module] of Array.from(sdk3BindingsCache.entries())) {
    resetCachedSdk3Client(dllPath, module.bindings)
    sdk3BindingsCache.delete(dllPath)
    module.library.unload()
  }
}

export async function probeSdk3(nativeDirectory: string): Promise<boolean> {
  const dllPath = path.join(nativeDirectory, "Everything3_x64.dll")

  try {
    const bindings = getBindings(dllPath)
    const client = getCachedSdk3Client(dllPath, bindings)
    return !isNullPointer(client)
  } catch (error) {
    if (error instanceof EverythingUnavailableError) {
      return false
    }
    throw error
  }
}

export async function searchWithSdk3(nativeDirectory: string, search: string, limit: number, options?: EverythingSearchOptions): Promise<EverythingSearchResult[]> {
  const dllPath = path.join(nativeDirectory, "Everything3_x64.dll")
  const bindings = getBindings(dllPath)
  const sortOrder = options?.sortOrder ?? DEFAULT_SORT_ORDER
  const folderOrder = options?.folderOrder ?? DEFAULT_FOLDER_ORDER
  const enableRunCount = options?.enableRunCount ?? DEFAULT_ENABLE_RUN_COUNT
  const hideResultOmissions = options?.hideResultOmissions ?? DEFAULT_HIDE_RESULT_OMISSIONS
  const includeRunCount = enableRunCount || sortOrder === "run_count_asc" || sortOrder === "run_count_desc"

  let client = getCachedSdk3Client(dllPath, bindings)
  if (isNullPointer(client)) {
    throw new EverythingUnavailableError(`Everything 1.5 connection failed via ${dllPath}`)
  }

  const searchState = bindings.createSearchState()
  if (isNullPointer(searchState)) {
    resetCachedSdk3Client(dllPath, bindings)
    throw new EverythingUnavailableError(`Everything 1.5 search state creation failed via ${dllPath}`)
  }

  try {
    bindings.setSearchMatchCase(searchState, 0)
    bindings.setSearchMatchWholeWords(searchState, 0)
    bindings.setSearchMatchPath(searchState, 0)
    bindings.setSearchHideResultOmissions(searchState, hideResultOmissions ? 1 : 0)
    bindings.setSearchText(searchState, search)
    if (limit > 0) {
      bindings.setSearchViewportCount(searchState, limit)
    }

    const sdk3Sort = EVERYTHING3_SORT_MAP[sortOrder] ?? EVERYTHING3_SORT_MAP[DEFAULT_SORT_ORDER]
    bindings.addSearchSort(searchState, sdk3Sort.propertyId, sdk3Sort.ascending ? 1 : 0)

    if (folderOrder === "folders_first") {
      bindings.setSearchSortMix(searchState, 0)
      bindings.setSearchFoldersFirst(searchState, EVERYTHING3_SEARCH_FOLDERS_FIRST_ALWAYS)
    } else if (folderOrder === "files_first") {
      bindings.setSearchSortMix(searchState, 0)
      bindings.setSearchFoldersFirst(searchState, EVERYTHING3_SEARCH_FOLDERS_FIRST_NEVER)
    } else if (folderOrder === "mix") {
      bindings.setSearchSortMix(searchState, 1)
    } else {
      bindings.setSearchSortMix(searchState, 0)
      bindings.setSearchFoldersFirst(searchState, EVERYTHING3_SEARCH_FOLDERS_FIRST_ASCENDING)
    }

    bindings.addSearchPropertyRequest(searchState, EVERYTHING3_PROPERTY_ID_PATH_AND_NAME)
    if (includeRunCount) {
      bindings.addSearchPropertyRequest(searchState, EVERYTHING3_PROPERTY_ID_RUN_COUNT)
    }

    const resultList = bindings.search(client, searchState)
    let finalResultList = resultList
    if (isNullPointer(finalResultList)) {
      resetCachedSdk3Client(dllPath, bindings)
      client = getCachedSdk3Client(dllPath, bindings)
      if (isNullPointer(client)) {
        throw new EverythingUnavailableError(`Everything 1.5 reconnection failed via ${dllPath}`)
      }
      finalResultList = bindings.search(client, searchState)
    }
    if (isNullPointer(finalResultList)) {
      throw new EverythingUnavailableError(`Everything 1.5 search failed via ${dllPath}`)
    }

    try {
      const results: EverythingSearchResult[] = []
      const count = bindings.getResultListViewportCount(finalResultList)
      const resultCount = limit > 0 ? Math.min(count, limit) : count

      for (let index = 0; index < resultCount; index += 1) {
        const output: [string] = ["\0".repeat(MAX_PATH_CHARS)]
        bindings.getResultFullPathName(finalResultList, index, output, MAX_PATH_CHARS)
        const filePath = output[0].replace(/\0+$/, "")
        if (!filePath) {
          continue
        }

        const entry: EverythingSearchResult = {
          path: filePath,
          isDirectory: bindings.isFolderResult(finalResultList, index)
        }
        if (includeRunCount) {
          entry.runCount = bindings.getResultRunCount(finalResultList, index)
        }

        results.push(entry)
      }

      return results
    } finally {
      bindings.destroyResultList(finalResultList)
    }
  } finally {
    bindings.destroySearchState(searchState)
  }
}

export async function incrementRunCountWithSdk3(nativeDirectory: string, targetPath: string): Promise<void> {
  const dllPath = path.join(nativeDirectory, "Everything3_x64.dll")
  const bindings = getBindings(dllPath)

  const client = getCachedSdk3Client(dllPath, bindings)
  if (isNullPointer(client)) {
    throw new EverythingUnavailableError(`Everything 1.5 connection failed via ${dllPath}`)
  }

  bindings.incRunCountFromFilename(client, targetPath)
}
