/**
 * Hand-written to mirror supabase/migrations/0001_initial_schema.sql.
 * Replace with `supabase gen types typescript` output if the Supabase CLI is used.
 */

export type Skill = 'reading' | 'listening' | 'speaking' | 'writing';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string;
          weekly_target_minutes: number;
          created_at: string;
        };
        Insert: {
          id: string;
          display_name: string;
          weekly_target_minutes?: number;
          created_at?: string;
        };
        Update: {
          display_name?: string;
          weekly_target_minutes?: number;
        };
        Relationships: [];
      };
      workspaces: {
        Row: {
          id: string;
          name: string;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name?: string;
          created_by: string;
          created_at?: string;
        };
        Update: {
          name?: string;
        };
        Relationships: [];
      };
      workspace_members: {
        Row: {
          workspace_id: string;
          user_id: string;
          role: 'owner' | 'member';
          joined_at: string;
        };
        Insert: {
          workspace_id: string;
          user_id: string;
          role?: 'owner' | 'member';
          joined_at?: string;
        };
        Update: {
          role?: 'owner' | 'member';
        };
        Relationships: [];
      };
      invitations: {
        Row: {
          id: string;
          workspace_id: string;
          code: string;
          created_by: string;
          expires_at: string;
          used_at: string | null;
          used_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          code: string;
          created_by: string;
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
          created_at?: string;
        };
        Update: {
          expires_at?: string;
          used_at?: string | null;
          used_by?: string | null;
        };
        Relationships: [];
      };
      planned_sessions: {
        Row: {
          id: string;
          user_id: string;
          skill: Skill;
          title: string;
          duration_minutes: number;
          planned_date: string | null;
          completed: boolean;
          /** Database-owned log timestamp; cleared when reconciliation reopens the plan. */
          logged_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          skill: Skill;
          title: string;
          duration_minutes: number;
          planned_date?: string | null;
          completed?: boolean;
          logged_at?: string | null;
          created_at?: string;
        };
        Update: {
          skill?: Skill;
          title?: string;
          duration_minutes?: number;
          planned_date?: string | null;
          completed?: boolean;
          logged_at?: string | null;
        };
        Relationships: [];
      };
      activities: {
        Row: {
          id: string;
          user_id: string;
          skill: Skill;
          title: string;
          duration_minutes: number;
          activity_date: string;
          notes: string | null;
          source_url: string | null;
          planned_session_id: string | null;
          /** Set only by the Study Room save RPC; ordinary clients cannot write it. */
          study_session_id: string | null;
          /** True only for the Activity whose insert claimed the plan (Yes / manual log). */
          marks_plan_completed: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          skill: Skill;
          title: string;
          duration_minutes: number;
          activity_date?: string;
          notes?: string | null;
          source_url?: string | null;
          planned_session_id?: string | null;
          study_session_id?: string | null;
          created_at?: string;
        };
        Update: {
          skill?: Skill;
          title?: string;
          duration_minutes?: number;
          activity_date?: string;
          notes?: string | null;
          source_url?: string | null;
          planned_session_id?: string | null;
        };
        Relationships: [];
      };
      study_sessions: {
        Row: {
          id: string;
          workspace_id: string;
          user_id: string;
          started_at: string;
          /** Start of the current running segment; NULL while paused/finished. */
          running_since: string | null;
          /** Non-NULL only while the session is explicitly paused. */
          paused_at: string | null;
          /** Focused milliseconds banked from completed running segments. */
          accumulated_ms: number;
          ended_at: string | null;
          /** Raw measured seconds until save; user-confirmed seconds after save. */
          duration_seconds: number | null;
          /** Raw measured minutes until save; user-confirmed minutes after save. */
          duration_minutes: number | null;
          /** Durable exactly-once flag; never cleared once set. */
          saved_at: string | null;
          title: string | null;
          skill: Skill | null;
          activity_date: string | null;
          /** Plan this session was started from; NULL for Free Study. */
          planned_session_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          user_id: string;
          started_at: string;
          running_since?: string | null;
          paused_at?: string | null;
          accumulated_ms?: number;
          ended_at?: string | null;
          duration_seconds?: number | null;
          duration_minutes?: number | null;
          saved_at?: string | null;
          title?: string | null;
          skill?: Skill | null;
          activity_date?: string | null;
          planned_session_id?: string | null;
          created_at?: string;
        };
        Update: {
          running_since?: string | null;
          paused_at?: string | null;
          accumulated_ms?: number;
          ended_at?: string | null;
          duration_seconds?: number | null;
          duration_minutes?: number | null;
          saved_at?: string | null;
          title?: string | null;
          skill?: Skill | null;
          activity_date?: string | null;
          planned_session_id?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_workspace_member: {
        Args: { p_workspace_id: string };
        Returns: boolean;
      };
      current_workspace_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
      shares_workspace_with: {
        Args: { p_other: string };
        Returns: boolean;
      };
      create_workspace: {
        Args: { p_name?: string | null };
        Returns: string;
      };
      create_invitation: {
        Args: Record<string, never>;
        Returns: string;
      };
      redeem_invitation: {
        Args: { p_code: string };
        Returns: string;
      };
      ensure_profile: {
        Args: Record<string, never>;
        Returns: {
          id: string;
          display_name: string;
          weekly_target_minutes: number;
          created_at: string;
        };
      };
      study_session_start: {
        Args: { p_planned_session_id: string | null };
        Returns: Database['public']['Tables']['study_sessions']['Row'];
      };
      study_session_pause: {
        Args: { p_session_id: string };
        Returns: Database['public']['Tables']['study_sessions']['Row'];
      };
      study_session_resume: {
        Args: { p_session_id: string };
        Returns: Database['public']['Tables']['study_sessions']['Row'];
      };
      study_session_stop: {
        Args: { p_session_id: string };
        Returns: Database['public']['Tables']['study_sessions']['Row'];
      };
      study_session_recover: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['study_sessions']['Row'] | null;
      };
      study_session_save: {
        Args: {
          p_session_id: string;
          p_title: string;
          p_skill: Skill;
          p_activity_date: string;
          p_duration_minutes: number;
          p_mark_completed: boolean;
        };
        Returns: string | null;
      };
      study_server_now: {
        Args: Record<string, never>;
        Returns: string;
      };
      study_session_cancel: {
        Args: { p_session_id: string };
        Returns: null;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type Profile = Database['public']['Tables']['profiles']['Row'];
export type Workspace = Database['public']['Tables']['workspaces']['Row'];
export type PlannedSession = Database['public']['Tables']['planned_sessions']['Row'];
export type PlannedSessionInsert = Database['public']['Tables']['planned_sessions']['Insert'];
export type Activity = Database['public']['Tables']['activities']['Row'];
export type ActivityInsert = Database['public']['Tables']['activities']['Insert'];
export type StudySession = Database['public']['Tables']['study_sessions']['Row'];
export type Invitation = Database['public']['Tables']['invitations']['Row'];
