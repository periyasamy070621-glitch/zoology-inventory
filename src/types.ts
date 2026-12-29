export type CategorySlug =
  | 'equipment'
  | 'chemicals'
  | 'glassware'
  | 'specimens'
  | 'slides'
  | 'charts'
  | 'consumables'
  | 'others';

export type NavPage =
  | 'dashboard'
  | 'equipment'
  | 'chemicals'
  | 'glassware'
  | 'specimens'
  | 'slides'
  | 'charts'
  | 'consumables'
  | 'others'
  | 'stock_in'
  | 'stock_out'
  | 'issue_return'
  | 'suppliers'
  | 'reports'
  | 'import'
  | 'backups'
  | 'staff'
  | 'settings';

export interface AuthUser {
  id: number;
  full_name: string;
  username: string;
  email: string | null;
  phone: string | null;
  staff_code: string | null;
  department: string;
  role: 'Administrator' | 'Staff';
  is_active: number;
  last_login_at: string | null;
}

export interface CategoryRecord {
  id: number;
  slug: CategorySlug;
  name: string;
  short_name: string;
  description: string;
  sort_order: number;
}

export interface InventoryItem {
  id: number;
  item_code: string;
  category_id: number;
  category_slug: CategorySlug;
  category_name: string;
  category_short_name?: string;
  name: string;
  sub_category: string | null;
  brand: string | null;
  model_number: string | null;
  serial_number: string | null;
  tracking_mode: 'quantity' | 'asset';
  unit: string;
  capacity: string | null;
  total_quantity: number;
  available_quantity: number;
  issued_quantity: number;
  damaged_quantity: number;
  expired_quantity: number;
  consumed_quantity: number;
  min_stock_level: number;
  purchase_date: string | null;
  purchase_cost: number;
  supplier_id: number | null;
  supplier_name?: string | null;
  warranty_details: string | null;
  storage_location: string | null;
  condition_status: string;
  maintenance_status: string | null;
  calibration_status: string | null;
  last_maintenance_date: string | null;
  next_maintenance_date: string | null;
  photo_url: string | null;
  description: string | null;
  chemical_formula: string | null;
  cas_number: string | null;
  hazard_classification: string | null;
  safety_precautions: string | null;
  sds_reference: string | null;
  is_archived: number;
  created_at: string;
  updated_at: string;
  // Specimen fields
  common_name?: string | null;
  sp_scientific_name?: string | null;
  kingdom?: string | null;
  phylum?: string | null;
  tax_class?: string | null;
  tax_order?: string | null;
  family?: string | null;
  genus?: string | null;
  species?: string | null;
  specimen_type?: string | null;
  preservation_method?: string | null;
  preservative_used?: string | null;
  collection_source?: string | null;
  collection_date?: string | null;
  container_number?: string | null;
  // Slide fields
  slide_specimen_name?: string | null;
  slide_scientific_name?: string | null;
  slide_type?: string | null;
  preparation_method?: string | null;
  staining_method?: string | null;
  tissue_or_organ?: string | null;
  slide_box_number?: string | null;
  shelf_number?: string | null;
  preparation_date?: string | null;
  prepared_by?: string | null;
  // Educational charts & models fields
  subject?: string | null;
  material_type?: string | null;
  topic?: string | null;
  material_size?: string | null;
  material_composition?: string | null;
  // Computed aggregates
  asset_count?: number;
  batch_count?: number;
  next_expiry_date?: string | null;
  expired_batch_count?: number;
  expiring_batch_count?: number;
}

export interface EquipmentAsset {
  id: number;
  inventory_item_id: number;
  asset_number: string;
  serial_number: string | null;
  brand: string | null;
  model_number: string | null;
  purchase_date: string | null;
  purchase_cost: number;
  warranty_expiry: string | null;
  storage_location: string | null;
  condition_status: string;
  availability_status: string;
  maintenance_status: string;
  calibration_status: string;
  last_maintenance_date: string | null;
  next_maintenance_date: string | null;
  remarks: string | null;
}

export interface MaintenanceRecord {
  id: number;
  inventory_item_id: number;
  equipment_asset_id: number | null;
  asset_number?: string | null;
  maintenance_type: string;
  maintenance_date: string;
  next_due_date: string | null;
  performed_by: string | null;
  cost: number;
  status: string;
  remarks: string | null;
  recorded_by_name?: string | null;
}

export interface ChemicalBatch {
  id: number;
  inventory_item_id: number;
  batch_number: string;
  manufacturer: string | null;
  quantity_received: number;
  quantity_available: number;
  quantity_consumed: number;
  quantity_expired: number;
  quantity_damaged: number;
  unit: string;
  purchase_date: string | null;
  expiry_date: string | null;
  purchase_cost: number;
  supplier_id: number | null;
  supplier_name?: string | null;
  storage_location: string | null;
  safety_note: string | null;
}

export interface Supplier {
  id: number;
  supplier_code: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst_number: string | null;
  supplier_category: string | null;
  remarks: string | null;
  is_archived: number;
  linked_items_count?: number;
  purchase_count?: number;
  total_purchased?: number;
}

export interface StockTransaction {
  id: number;
  transaction_code: string;
  transaction_type: 'IN' | 'OUT';
  inventory_item_id: number;
  item_code?: string;
  item_name?: string;
  category_name?: string;
  batch_number?: string | null;
  supplier_name?: string | null;
  receipt_number?: string | null;
  quantity: number;
  unit: string;
  reason: string | null;
  invoice_number: string | null;
  total_cost: number;
  purchase_date: string | null;
  transaction_date: string;
  processed_by_name?: string | null;
  remarks: string | null;
}

export interface IssueLine {
  id: number;
  issue_id: number;
  inventory_item_id: number;
  item_code: string;
  item_name: string;
  category_name: string;
  equipment_asset_id: number | null;
  asset_number?: string | null;
  chemical_batch_id: number | null;
  batch_number?: string | null;
  quantity_issued: number;
  quantity_returned: number;
  quantity_damaged: number;
  quantity_pending: number;
  unit: string;
}

export interface IssueRecord {
  id: number;
  issue_code: string;
  person_type: 'Student' | 'Staff';
  person_name: string;
  register_number: string | null;
  class_and_year: string | null;
  department: string;
  staff_id_code: string | null;
  issue_date: string;
  expected_return_date: string;
  purpose: string | null;
  remarks: string | null;
  status: 'Issued' | 'Partially Returned' | 'Returned';
  is_overdue: number;
  issued_by_name?: string | null;
  items: IssueLine[];
}

export interface DashboardData {
  categoryStats: Array<{
    id: number;
    slug: CategorySlug;
    name: string;
    short_name: string;
    record_count: number;
    total_qty: number;
    available_qty: number;
    issued_qty: number;
    damaged_qty: number;
  }>;
  summary: {
    totalRecords: number;
    totalAvailable: number;
    totalPhysical: number;
    totalIssued: number;
    lowStockItems: number;
    expiringChemicals: number;
    expiredChemicals: number;
    damagedEquipment: number;
    pendingReturns: number;
    overdueReturns: number;
    nearExpiryDays: number;
  };
  charts: {
    monthlyStock: Array<{ month: string; stock_in: number; stock_out: number }>;
    issueStats: Array<{ month: string; issues_count: number; returned_count: number; pending_count: number }>;
  };
  activity: {
    recentItems: Array<{ id: number; item_code: string; name: string; available_quantity: number; unit: string; category_name: string; category_slug: CategorySlug; created_at: string }>;
    recentStockIn: Array<{ id: number; transaction_code: string; quantity: number; unit: string; transaction_date: string; invoice_number: string | null; item_name: string; category_name: string }>;
    recentStockOut: Array<{ id: number; transaction_code: string; quantity: number; unit: string; reason: string; transaction_date: string; item_name: string; category_name: string }>;
    recentIssues: Array<{ id: number; issue_code: string; person_type: string; person_name: string; issue_date: string; expected_return_date: string; status: string; item_count: number }>;
    pendingReturnsList: Array<{ id: number; issue_code: string; person_type: string; person_name: string; register_number: string | null; expected_return_date: string; status: string; pending_qty: number }>;
    lowStockAlerts: Array<{ id: number; item_code: string; name: string; available_quantity: number; min_stock_level: number; unit: string; category_name: string }>;
    expiryAlerts: Array<{ id: number; batch_number: string; quantity_available: number; unit: string; expiry_date: string; item_id: number; item_code: string; item_name: string; alert_status: 'Expired' | 'Near Expiry' }>;
  };
}
