import koffi from "koffi"
import { disposeSdk3, incrementRunCountWithSdk3, searchWithSdk3 } from "../everything/sdk3"

jest.mock("koffi", () => ({
  __esModule: true,
  default: {
    load: jest.fn()
  }
}))

describe("searchWithSdk3", () => {
  afterEach(() => {
    disposeSdk3()
    jest.clearAllMocks()
  })

  test("does not force regex off because that disables Everything search syntax", async () => {
    const setSearchRegex = jest.fn()
    const searchState = {}
    const client = {}
    const resultList = {}
    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything3_ConnectW")) {
          return jest.fn().mockReturnValue(client)
        }
        if (signature.includes("Everything3_CreateSearchState")) {
          return jest.fn().mockReturnValue(searchState)
        }
        if (signature.includes("Everything3_Search")) {
          return jest.fn().mockReturnValue(resultList)
        }
        if (signature.includes("Everything3_GetResultListViewportCount")) {
          return jest.fn().mockReturnValue(0)
        }
        if (signature.includes("Everything3_SetSearchRegex")) {
          return setSearchRegex
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "ext:pdf test", 30)

    expect(setSearchRegex).not.toHaveBeenCalled()
  })

  test("applies sort order and folder/file ordering options natively", async () => {
    const addSearchSort = jest.fn().mockReturnValue(1)
    const setSearchFoldersFirst = jest.fn().mockReturnValue(1)
    const setSearchSortMix = jest.fn().mockReturnValue(1)
    const searchState = {}
    const client = {}
    const resultList = {}
    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything3_ConnectW")) {
          return jest.fn().mockReturnValue(client)
        }
        if (signature.includes("Everything3_CreateSearchState")) {
          return jest.fn().mockReturnValue(searchState)
        }
        if (signature.includes("Everything3_AddSearchSort")) {
          return addSearchSort
        }
        if (signature.includes("Everything3_SetSearchFoldersFirst")) {
          return setSearchFoldersFirst
        }
        if (signature.includes("Everything3_SetSearchSortMix")) {
          return setSearchSortMix
        }
        if (signature.includes("Everything3_Search")) {
          return jest.fn().mockReturnValue(resultList)
        }
        if (signature.includes("Everything3_GetResultListViewportCount")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "report", 30, {
      sortOrder: "date_modified_desc",
      folderOrder: "files_first"
    })
    expect(addSearchSort).toHaveBeenLastCalledWith(searchState, 5, 0)
    expect(setSearchSortMix).toHaveBeenLastCalledWith(searchState, 0)
    expect(setSearchFoldersFirst).toHaveBeenLastCalledWith(searchState, 2)

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "report", 30, {
      sortOrder: "date_created_asc",
      folderOrder: "folders_first"
    })
    expect(addSearchSort).toHaveBeenLastCalledWith(searchState, 6, 1)
    expect(setSearchSortMix).toHaveBeenLastCalledWith(searchState, 0)
    expect(setSearchFoldersFirst).toHaveBeenLastCalledWith(searchState, 1)

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "report", 30, {
      sortOrder: "size_desc",
      folderOrder: "mix"
    })
    expect(addSearchSort).toHaveBeenLastCalledWith(searchState, 2, 0)
    expect(setSearchSortMix).toHaveBeenLastCalledWith(searchState, 1)
  })

  test("applies hideResultOmissions, reads run count, and increments run count via Everything 1.5", async () => {
    const setSearchHideResultOmissions = jest.fn().mockReturnValue(1)
    const addSearchPropertyRequest = jest.fn()
    const getResultRunCount = jest.fn().mockReturnValue(12)
    const incRunCount = jest.fn().mockReturnValue(13)
    const searchState = {}
    const client = {}
    const resultList = {}
    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything3_ConnectW")) {
          return jest.fn().mockReturnValue(client)
        }
        if (signature.includes("Everything3_CreateSearchState")) {
          return jest.fn().mockReturnValue(searchState)
        }
        if (signature.includes("Everything3_SetSearchHideResultOmissions")) {
          return setSearchHideResultOmissions
        }
        if (signature.includes("Everything3_AddSearchPropertyRequest")) {
          return addSearchPropertyRequest
        }
        if (signature.includes("Everything3_Search")) {
          return jest.fn().mockReturnValue(resultList)
        }
        if (signature.includes("Everything3_GetResultListViewportCount")) {
          return jest.fn().mockReturnValue(1)
        }
        if (signature.includes("Everything3_GetResultFullPathNameW")) {
          return jest.fn((_rl: unknown, _index: number, output: [string]) => {
            output[0] = "C:\\Docs\\todo.txt"
            return output[0].length
          })
        }
        if (signature.includes("Everything3_IsFolderResult")) {
          return jest.fn().mockReturnValue(false)
        }
        if (signature.includes("Everything3_GetResultRunCount")) {
          return getResultRunCount
        }
        if (signature.includes("Everything3_IncRunCountFromFilenameW")) {
          return incRunCount
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    const results = await searchWithSdk3("C:\\Plugins\\Everything\\native", "todo", 10, {
      enableRunCount: true,
      hideResultOmissions: true
    })
    expect(setSearchHideResultOmissions).toHaveBeenLastCalledWith(searchState, 1)
    expect(addSearchPropertyRequest).toHaveBeenCalledWith(searchState, 10)
    expect(results).toEqual([{ path: "C:\\Docs\\todo.txt", isDirectory: false, runCount: 12 }])

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "todo", 10, {
      enableRunCount: false,
      hideResultOmissions: false
    })
    expect(setSearchHideResultOmissions).toHaveBeenLastCalledWith(searchState, 0)

    await incrementRunCountWithSdk3("C:\\Plugins\\Everything\\native", "C:\\Docs\\todo.txt")
    expect(incRunCount).toHaveBeenCalledWith(client, "C:\\Docs\\todo.txt")
  })

  test("binds Everything 1.5 BOOL parameters as int values", async () => {
    const setSearchMatchCase = jest.fn()
    const setSearchMatchWholeWords = jest.fn()
    const setSearchMatchPath = jest.fn()
    const setSearchText = jest.fn()
    const searchState = {}
    const client = {}
    const resultList = {}
    const signatures: string[] = []
    const library = {
      func: jest.fn((signature: string) => {
        signatures.push(signature)
        if (signature.includes("Everything3_ConnectW")) {
          return jest.fn().mockReturnValue(client)
        }
        if (signature.includes("Everything3_CreateSearchState")) {
          return jest.fn().mockReturnValue(searchState)
        }
        if (signature.includes("Everything3_SetSearchMatchCase")) {
          return setSearchMatchCase
        }
        if (signature.includes("Everything3_SetSearchMatchWholeWords")) {
          return setSearchMatchWholeWords
        }
        if (signature.includes("Everything3_SetSearchMatchPath")) {
          return setSearchMatchPath
        }
        if (signature.includes("Everything3_SetSearchTextW")) {
          return setSearchText
        }
        if (signature.includes("Everything3_Search")) {
          return jest.fn().mockReturnValue(resultList)
        }
        if (signature.includes("Everything3_GetResultListViewportCount")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    await searchWithSdk3("C:\\Plugins\\Everything\\native", "简单", 30)

    expect(signatures).toContain("void __stdcall Everything3_SetSearchMatchCase(void *searchState, int enabled)")
    expect(signatures).toContain("void __stdcall Everything3_SetSearchMatchWholeWords(void *searchState, int enabled)")
    expect(signatures).toContain("void __stdcall Everything3_SetSearchMatchPath(void *searchState, int enabled)")
    expect(signatures).toContain("int __stdcall Everything3_AddSearchSort(void *searchState, uint32_t propertyId, int ascending)")
    expect(signatures).toContain("int __stdcall Everything3_SetSearchFoldersFirst(void *searchState, uint32_t foldersFirstType)")
    expect(signatures).toContain("int __stdcall Everything3_SetSearchSortMix(void *searchState, int mix)")
    expect(signatures.some(signature => signature.includes("bool enabled"))).toBe(false)
    expect(setSearchMatchCase).toHaveBeenCalledWith(searchState, 0)
    expect(setSearchMatchWholeWords).toHaveBeenCalledWith(searchState, 0)
    expect(setSearchMatchPath).toHaveBeenCalledWith(searchState, 0)
    expect(setSearchText).toHaveBeenCalledWith(searchState, "简单")
  })
})
