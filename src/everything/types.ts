export type EverythingSortOrder =
  | "name_asc"
  | "name_desc"
  | "path_asc"
  | "path_desc"
  | "size_asc"
  | "size_desc"
  | "extension_asc"
  | "extension_desc"
  | "type_name_asc"
  | "type_name_desc"
  | "date_created_asc"
  | "date_created_desc"
  | "date_modified_asc"
  | "date_modified_desc"
  | "attributes_asc"
  | "attributes_desc"
  | "file_list_filename_asc"
  | "file_list_filename_desc"
  | "run_count_asc"
  | "run_count_desc"
  | "date_recently_changed_asc"
  | "date_recently_changed_desc"
  | "date_accessed_asc"
  | "date_accessed_desc"
  | "date_run_asc"
  | "date_run_desc"

export type EverythingFolderOrder = "default" | "folders_first" | "files_first" | "mix"

export interface EverythingSearchOptions {
  sortOrder?: EverythingSortOrder
  folderOrder?: EverythingFolderOrder
  enableRunCount?: boolean
  hideResultOmissions?: boolean
}

export const DEFAULT_SORT_ORDER: EverythingSortOrder = "name_asc"
export const DEFAULT_FOLDER_ORDER: EverythingFolderOrder = "default"
export const DEFAULT_ENABLE_RUN_COUNT = true
export const DEFAULT_HIDE_RESULT_OMISSIONS = true

export const EVERYTHING_SORT_ORDER_VALUES: readonly EverythingSortOrder[] = [
  "name_asc",
  "name_desc",
  "path_asc",
  "path_desc",
  "size_asc",
  "size_desc",
  "extension_asc",
  "extension_desc",
  "type_name_asc",
  "type_name_desc",
  "date_created_asc",
  "date_created_desc",
  "date_modified_asc",
  "date_modified_desc",
  "attributes_asc",
  "attributes_desc",
  "file_list_filename_asc",
  "file_list_filename_desc",
  "run_count_asc",
  "run_count_desc",
  "date_recently_changed_asc",
  "date_recently_changed_desc",
  "date_accessed_asc",
  "date_accessed_desc",
  "date_run_asc",
  "date_run_desc"
]

export const EVERYTHING_FOLDER_ORDER_VALUES: readonly EverythingFolderOrder[] = ["default", "folders_first", "files_first", "mix"]

export interface EverythingSearchResult {
  path: string
  isDirectory: boolean
  runCount?: number
}

export type SearchWithSdk = (search: string, limit: number, options?: EverythingSearchOptions) => Promise<EverythingSearchResult[]>
