import koffi from "koffi"
import { disposeSdk2, incrementRunCountWithSdk2, scopeSdk2SearchByType, searchWithSdk2 } from "../everything/sdk2"

jest.mock("koffi", () => ({
  __esModule: true,
  default: {
    load: jest.fn()
  }
}))

describe("scopeSdk2SearchByType", () => {
  test("groups normal and OR queries with angle brackets", () => {
    expect(scopeSdk2SearchByType("test data", "file")).toBe("file:<test data>")
    expect(scopeSdk2SearchByType("foo | bar", "folder")).toBe("folder:<foo | bar>")
    expect(scopeSdk2SearchByType("ext:pdf <a | b>", "file")).toBe("file:<ext:pdf <a | b>>")
  })

  test("falls back to space-separated qualifier when angle brackets are unbalanced", () => {
    expect(scopeSdk2SearchByType("a < b", "file")).toBe("file: a < b")
    expect(scopeSdk2SearchByType("a > b", "folder")).toBe("folder: a > b")
  })
})

describe("searchWithSdk2", () => {
  afterEach(() => {
    disposeSdk2()
    jest.clearAllMocks()
  })

  test("sets sort order explicitly for default and custom sort options", async () => {
    const setSort = jest.fn()
    const setOffset = jest.fn()
    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything_SetSort")) {
          return setSort
        }
        if (signature.includes("Everything_SetOffset")) {
          return setOffset
        }
        if (signature.includes("Everything_QueryW")) {
          return jest.fn().mockReturnValue(1)
        }
        if (signature.includes("Everything_GetNumResults")) {
          return jest.fn().mockReturnValue(0)
        }
        if (signature.includes("Everything_GetLastError")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    await searchWithSdk2("C:\\Plugins\\Everything\\native", "test data", 30)
    expect(setOffset).toHaveBeenCalledWith(0)
    expect(setSort).toHaveBeenLastCalledWith(1)

    await searchWithSdk2("C:\\Plugins\\Everything\\native", "test data", 30, { sortOrder: "date_modified_desc" })
    expect(setSort).toHaveBeenLastCalledWith(14)

    await searchWithSdk2("C:\\Plugins\\Everything\\native", "test data", 30, { sortOrder: "size_desc" })
    expect(setSort).toHaveBeenLastCalledWith(6)
  })

  test("queries folders then files for folders_first and files then folders for files_first", async () => {
    const searches: string[] = []
    const maxes: number[] = []
    let callIndex = 0
    const queryBatches = [
      [{ path: "C:\\Docs\\FolderA", isFolder: 1 }],
      [
        { path: "C:\\Docs\\a.txt", isFolder: 0 },
        { path: "C:\\Docs\\b.txt", isFolder: 0 }
      ],
      [
        { path: "C:\\Docs\\a.txt", isFolder: 0 },
        { path: "C:\\Docs\\b.txt", isFolder: 0 }
      ]
    ]

    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything_SetSearchW")) {
          return jest.fn((value: string) => {
            searches.push(value)
          })
        }
        if (signature.includes("Everything_SetMax")) {
          return jest.fn((value: number) => {
            maxes.push(value)
          })
        }
        if (signature.includes("Everything_QueryW")) {
          return jest.fn(() => {
            callIndex += 1
            return 1
          })
        }
        if (signature.includes("Everything_GetNumResults")) {
          return jest.fn(() => queryBatches[callIndex - 1]?.length ?? 0)
        }
        if (signature.includes("Everything_GetResultFullPathNameW")) {
          return jest.fn((index: number, output: [string]) => {
            const item = queryBatches[callIndex - 1]?.[index]
            output[0] = item?.path ?? ""
            return output[0].length
          })
        }
        if (signature.includes("Everything_IsFolderResult")) {
          return jest.fn((index: number) => queryBatches[callIndex - 1]?.[index]?.isFolder ?? 0)
        }
        if (signature.includes("Everything_GetLastError")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    const foldersFirstResults = await searchWithSdk2("C:\\Plugins\\Everything\\native", "docs", 3, {
      sortOrder: "date_modified_desc",
      folderOrder: "folders_first"
    })

    expect(searches).toEqual(["folder:<docs>", "file:<docs>"])
    expect(maxes).toEqual([3, 2])
    expect(foldersFirstResults).toEqual([
      { path: "C:\\Docs\\FolderA", isDirectory: true, runCount: undefined },
      { path: "C:\\Docs\\a.txt", isDirectory: false, runCount: undefined },
      { path: "C:\\Docs\\b.txt", isDirectory: false, runCount: undefined }
    ])

    searches.length = 0
    maxes.length = 0

    const filesFirstResults = await searchWithSdk2("C:\\Plugins\\Everything\\native", "docs", 2, {
      sortOrder: "name_asc",
      folderOrder: "files_first",
      enableRunCount: false
    })

    expect(searches).toEqual(["file:<docs>"])
    expect(maxes).toEqual([2])
    expect(filesFirstResults).toEqual([
      { path: "C:\\Docs\\a.txt", isDirectory: false },
      { path: "C:\\Docs\\b.txt", isDirectory: false }
    ])
  })

  test("requests and reads run count when enabled and increments run count via Everything 1.4", async () => {
    const setRequestFlags = jest.fn()
    const getResultRunCount = jest.fn().mockReturnValue(7)
    const incRunCount = jest.fn().mockReturnValue(8)
    const library = {
      func: jest.fn((signature: string) => {
        if (signature.includes("Everything_SetRequestFlags")) {
          return setRequestFlags
        }
        if (signature.includes("Everything_QueryW")) {
          return jest.fn().mockReturnValue(1)
        }
        if (signature.includes("Everything_GetNumResults")) {
          return jest.fn().mockReturnValue(1)
        }
        if (signature.includes("Everything_GetResultFullPathNameW")) {
          return jest.fn((_index: number, output: [string]) => {
            output[0] = "C:\\Docs\\notes.md"
            return output[0].length
          })
        }
        if (signature.includes("Everything_IsFolderResult")) {
          return jest.fn().mockReturnValue(0)
        }
        if (signature.includes("Everything_GetResultRunCount")) {
          return getResultRunCount
        }
        if (signature.includes("Everything_IncRunCountFromFileNameW")) {
          return incRunCount
        }
        if (signature.includes("Everything_GetLastError")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    const results = await searchWithSdk2("C:\\Plugins\\Everything\\native", "notes", 10, { enableRunCount: true })
    expect(setRequestFlags).toHaveBeenLastCalledWith(0x00000001 | 0x00000002 | 0x00000400)
    expect(results).toEqual([{ path: "C:\\Docs\\notes.md", isDirectory: false, runCount: 7 }])

    await incrementRunCountWithSdk2("C:\\Plugins\\Everything\\native", "C:\\Docs\\notes.md")
    expect(incRunCount).toHaveBeenCalledWith("C:\\Docs\\notes.md")
  })

  test("binds Everything 1.4 BOOL parameters as int values", async () => {
    const setMatchPath = jest.fn()
    const setMatchCase = jest.fn()
    const setMatchWholeWord = jest.fn()
    const setRegex = jest.fn()
    const query = jest.fn().mockReturnValue(1)
    const signatures: string[] = []
    const library = {
      func: jest.fn((signature: string) => {
        signatures.push(signature)
        if (signature.includes("Everything_SetMatchPath")) {
          return setMatchPath
        }
        if (signature.includes("Everything_SetMatchCase")) {
          return setMatchCase
        }
        if (signature.includes("Everything_SetMatchWholeWord")) {
          return setMatchWholeWord
        }
        if (signature.includes("Everything_SetRegex")) {
          return setRegex
        }
        if (signature.includes("Everything_QueryW")) {
          return query
        }
        if (signature.includes("Everything_GetNumResults")) {
          return jest.fn().mockReturnValue(0)
        }
        if (signature.includes("Everything_GetLastError")) {
          return jest.fn().mockReturnValue(0)
        }
        return jest.fn()
      }),
      unload: jest.fn()
    }

    ;(koffi.load as jest.Mock).mockReturnValue(library)

    await searchWithSdk2("C:\\Plugins\\Everything\\native", "test data", 30)

    expect(signatures).toContain("void __stdcall Everything_SetMatchPath(int enabled)")
    expect(signatures).toContain("void __stdcall Everything_SetMatchCase(int enabled)")
    expect(signatures).toContain("void __stdcall Everything_SetMatchWholeWord(int enabled)")
    expect(signatures).toContain("void __stdcall Everything_SetRegex(int enabled)")
    expect(signatures).toContain("void __stdcall Everything_SetSort(uint32_t sortType)")
    expect(signatures).toContain("int __stdcall Everything_QueryW(int waitForResults)")
    expect(signatures).toContain("int __stdcall Everything_IsFolderResult(uint32_t index)")
    expect(signatures.some(signature => signature.includes("bool enabled") || signature.includes("bool waitForResults"))).toBe(false)
    expect(setMatchPath).toHaveBeenCalledWith(0)
    expect(setMatchCase).toHaveBeenCalledWith(0)
    expect(setMatchWholeWord).toHaveBeenCalledWith(0)
    expect(setRegex).toHaveBeenCalledWith(0)
    expect(query).toHaveBeenCalledWith(1)
  })
})
