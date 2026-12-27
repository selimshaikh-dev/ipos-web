import {
  Supplier,
  SupplierApprovalStatus
} from '../../supplier-directory/models/supplier.model';

export interface SupplierApproval {
  supplier: Supplier;
  approvalStatus: SupplierApprovalStatus;
  submittedByUserId: string | null;
  submittedByUserName: string | null;
  submittedAtUtc: string | null;
  reviewedByUserId: string | null;
  reviewedByUserName: string | null;
  reviewedAtUtc: string | null;
  approvalRemarks: string | null;
}

export interface SupplierApprovalPagedResult {
  items: SupplierApproval[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierApprovalListQuery {
  approvalStatus?: SupplierApprovalStatus;
  includeInactive?: boolean;
  code?: string;
  name?: string;
  supplierGroupId?: number;
  phone?: string;
  isActive?: boolean;
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  pageNumber?: number;
  pageSize?: number;
}

export interface SupplierApprovalHistory {
  id: number;
  companyId: number;
  supplierId: number;
  previousStatus: SupplierApprovalStatus;
  newStatus: SupplierApprovalStatus;
  actionByUserId: string;
  actionByUserName: string | null;
  actionAtUtc: string;
  remarks: string | null;
}

export interface SupplierApprovalHistoryPagedResult {
  items: SupplierApprovalHistory[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierApprovalHistoryListQuery {
  pageNumber?: number;
  pageSize?: number;
}

export interface ChangeSupplierApprovalStatusRequest {
  rowVersion: string;
  remarks?: string | null;
}