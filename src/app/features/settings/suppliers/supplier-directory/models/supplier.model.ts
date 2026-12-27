export enum SupplierApprovalStatus {
  NotSubmitted = 0,
  Pending = 1,
  Approved = 2,
  Rejected = 3
}

export interface Supplier {
  id: number;
  companyId: number;
  supplierGroupId: number | null;
  supplierGroupName: string | null;
  code: string;
  name: string;
  contactPerson: string | null;
  designation: string | null;
  phone: string | null;
  alternatePhone: string | null;
  email: string | null;
  tradeLicenseNumber: string | null;
  tin: string | null;
  bin: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  creditPeriodDays: number;
  notes: string | null;
  isActive: boolean;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  rowVersion: string;
  approvalStatus: SupplierApprovalStatus;
}

export interface SupplierPagedResult {
  items: Supplier[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface SupplierListQuery {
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

export interface CreateSupplierRequest {
  name: string;
  supplierGroupId: number | null;
  contactPerson: string | null;
  designation: string | null;
  phone: string | null;
  alternatePhone: string | null;
  email: string | null;
  tradeLicenseNumber: string | null;
  tin: string | null;
  bin: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  creditPeriodDays: number;
  notes: string | null;
  allowPossibleDuplicate?: boolean;
}

export interface UpdateSupplierRequest {
  name: string;
  supplierGroupId: number | null;
  contactPerson: string | null;
  designation: string | null;
  phone: string | null;
  alternatePhone: string | null;
  email: string | null;
  tradeLicenseNumber: string | null;
  tin: string | null;
  bin: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  creditPeriodDays: number;
  notes: string | null;
  rowVersion: string;
  allowPossibleDuplicate?: boolean;
}

export interface ChangeSupplierStatusRequest {
  rowVersion: string;
}