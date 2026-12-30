// Company-scoped role assignment contracts.
// Assignment status is not a guarantee of effective permission.

export type RoleAssignmentScope = 'all' | 'company' | 'branch';

export interface RoleAssignment {
  id: number;
  companyId: number;
  userId: string;
  fullName: string;
  email: string | null;
  isUserActive: boolean;
  hasActiveCompanyAccess: boolean;
  accessRoleId: number;
  roleCode: string;
  roleName: string;
  isSystemRole: boolean;
  isRoleActive: boolean;
  branchId: number | null;
  branchCode: string | null;
  branchName: string | null;
  isBranchActive: boolean | null;
  hasActiveBranchAccess: boolean | null;
  isActive: boolean;
  createdAtUtc: string;
  updatedAtUtc: string | null;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  rowVersion: string;
}

export interface RoleAssignmentPagedResult {
  items: RoleAssignment[];
  totalCount: number;
  pageNumber: number;
  pageSize: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

export interface RoleAssignmentListQuery {
  search?: string;
  userId?: string;
  accessRoleId?: number;
  branchId?: number;
  scope?: RoleAssignmentScope;
  isActive?: boolean;
  pageNumber?: number;
  pageSize?: number;
}

export interface AssignRoleRequest {
  userId: string;
  accessRoleId: number;
  branchId: number | null;
}

export interface AssignRoleResponse {
  assignmentId: number;
  message: string;
}

export interface RevokeRoleRequest {
  rowVersion: string;
}

export interface RevokeRoleResponse {
  message: string;
}