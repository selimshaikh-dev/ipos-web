export interface SupplierGroup {
  id: number;
  companyId: number;
  code: string;
  name: string;
  isActive: boolean;
  rowVersion: string;
}

export interface SupplierGroupPagedResult {
  items: SupplierGroup[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierGroupListQuery {
  includeInactive?: boolean;
  code?: string;
  name?: string;
  isActive?: boolean;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  pageNumber?: number;
  pageSize?: number;
}

export interface CreateSupplierGroupRequest {
  name: string;
}

export interface UpdateSupplierGroupRequest {
  name: string;
  rowVersion: string;
}

export interface ChangeSupplierGroupStatusRequest {
  rowVersion: string;
}