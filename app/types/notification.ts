// app/types/notification.ts

export interface RequestedActionNotificationItem {
  id: string
  type: string
  data: Record<string, unknown>
  date?: string
  read?: boolean
}
