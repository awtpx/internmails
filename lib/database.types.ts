/**
 * Hand-written Supabase types matching `supabase/schema.sql`.
 * Regenerate with: npx supabase gen types typescript --project-id <ref> > lib/database.types.ts
 */
export type Database = {
  public: {
    Tables: {
      companies: {
        Row: {
          id: string;
          name: string;
          normalized_name: string;
          domain: string | null;
          careers_url: string | null;
          last_scraped_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          normalized_name: string;
          domain?: string | null;
          careers_url?: string | null;
          last_scraped_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          normalized_name?: string;
          domain?: string | null;
          careers_url?: string | null;
          last_scraped_at?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      company_emails: {
        Row: {
          id: string;
          company_id: string;
          email: string;
          role_tag: string;
          priority_score: number;
          source_url: string | null;
          verified_mx: boolean;
          upvotes: number;
          bounce_reports: number;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          company_id: string;
          email: string;
          role_tag?: string;
          priority_score?: number;
          source_url?: string | null;
          verified_mx?: boolean;
          upvotes?: number;
          bounce_reports?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          company_id?: string;
          email?: string;
          role_tag?: string;
          priority_score?: number;
          source_url?: string | null;
          verified_mx?: boolean;
          upvotes?: number;
          bounce_reports?: number;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'company_emails_company_id_fkey';
            columns: ['company_id'];
            isOneToOne: false;
            referencedRelation: 'companies';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      increment_email_vote: {
        Args: { email_id: string; vote_type: string };
        Returns: {
          id: string;
          upvotes: number;
          bounce_reports: number;
          is_active: boolean;
        }[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
