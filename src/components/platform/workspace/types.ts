import type { RegistrationStatus } from "@/actions/events";
import type { DbAgentAuditLog } from "@/db/schema";

export interface WorkspaceEventData {
  id: number;
  slug: string;
  title: string;
  eventType: string;
  startTime: string;
  endTime: string;
  totalBudget: number;
  seatLimit: number;
  requireApproval: boolean;
  agentAuditLog: DbAgentAuditLog;
  venue: {
    id: number;
    name: string;
    address: string;
    capacity: number;
  };
}

export interface WorkspaceScheduleItem {
  id: number;
  startTime: string;
  endTime: string;
  activity: string;
  owner: string;
  wasFixedByCritic: boolean;
}

export interface WorkspaceBudgetItem {
  id: number;
  category: string;
  itemName: string;
  plannedAmount: number;
  actualSpent: number;
  wasFixedByCritic: boolean;
}

export interface WorkspaceChecklistItem {
  id: number;
  task: string;
  timelineGroup: string;
  isCompleted: boolean;
}

export interface WorkspaceRegistrationItem {
  id: number;
  guestName: string;
  guestEmail: string;
  customAnswers: Record<string, string>;
  status: RegistrationStatus;
  ticketCode: string;
  checkedInAt: string | null;
  createdAt: string;
}

export type WorkspaceTab = "audit" | "schedule" | "budget" | "guests";
export type GuestFilter = "ALL" | RegistrationStatus;
