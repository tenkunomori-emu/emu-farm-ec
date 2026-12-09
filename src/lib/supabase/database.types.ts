
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "admins": {
                  Row: {
                    "auth_user_id": string | null,"created_at": string,"id": string,"removed_at": string | null,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"created_at"?: string,"id"?: string,"removed_at"?: string | null,"role": string
                  }
                  Update: {
                    "auth_user_id"?: string | null,"created_at"?: string,"id"?: string,"removed_at"?: string | null,"role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"expiring_links": {
                  Row: {
                    "auth_user_id": string | null,"created_at": string,"expires_at": string,"id": string,"producer_invitation_id": string | null,"purpose": string,"revoked_at": string | null,"token_hash": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"created_at"?: string,"expires_at": string,"id": string,"producer_invitation_id"?: string | null,"purpose": string,"revoked_at"?: string | null,"token_hash": string,"used_at"?: string | null
                  }
                  Update: {
                    "auth_user_id"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"producer_invitation_id"?: string | null,"purpose"?: string,"revoked_at"?: string | null,"token_hash"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expiring_links_producer_invitation_id_fkey"
      columns: ["producer_invitation_id"]
isOneToOne: false
      referencedRelation: "producer_invitations"
      referencedColumns: ["id"]
    }
                  ]
                },"login_sessions": {
                  Row: {
                    "auth_user_id": string,"created_at": string,"reauthenticated_at": string | null,"second_factor_verified_at": string | null,"session_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id": string,"created_at"?: string,"reauthenticated_at"?: string | null,"second_factor_verified_at"?: string | null,"session_id": string
                  }
                  Update: {
                    "auth_user_id"?: string,"created_at"?: string,"reauthenticated_at"?: string | null,"second_factor_verified_at"?: string | null,"session_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"login_throttles": {
                  Row: {
                    "email_key": string,"last_password_failure_at": string | null,"last_second_factor_failure_at": string | null,"password_failures": number,"reset_marker_hash": string | null,"reset_marker_issued_at": string | null,"second_factor_failures": number
                  }
                  ComputedFields: never
                  Insert: {
                    "email_key": string,"last_password_failure_at"?: string | null,"last_second_factor_failure_at"?: string | null,"password_failures"?: number,"reset_marker_hash"?: string | null,"reset_marker_issued_at"?: string | null,"second_factor_failures"?: number
                  }
                  Update: {
                    "email_key"?: string,"last_password_failure_at"?: string | null,"last_second_factor_failure_at"?: string | null,"password_failures"?: number,"reset_marker_hash"?: string | null,"reset_marker_issued_at"?: string | null,"second_factor_failures"?: number
                  }
                  Relationships: [
                    
                  ]
                },"member_addresses": {
                  Row: {
                    "address_line": string,"building": string | null,"created_at": string,"id": string,"is_default": boolean,"member_id": string,"phone": string,"postal_code": string,"prefecture_code": number,"recipient_name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line": string,"building"?: string | null,"created_at"?: string,"id"?: string,"is_default"?: boolean,"member_id": string,"phone": string,"postal_code": string,"prefecture_code": number,"recipient_name": string,"updated_at"?: string
                  }
                  Update: {
                    "address_line"?: string,"building"?: string | null,"created_at"?: string,"id"?: string,"is_default"?: boolean,"member_id"?: string,"phone"?: string,"postal_code"?: string,"prefecture_code"?: number,"recipient_name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_addresses_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"members": {
                  Row: {
                    "auth_user_id": string | null,"created_at": string,"id": string,"terms_agreed_at": string,"withdrawn_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"created_at"?: string,"id"?: string,"terms_agreed_at": string,"withdrawn_at"?: string | null
                  }
                  Update: {
                    "auth_user_id"?: string | null,"created_at"?: string,"id"?: string,"terms_agreed_at"?: string,"withdrawn_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"producer_fee_rate_changes": {
                  Row: {
                    "changed_at": string,"changed_by_admin_id": string,"id": string,"new_percent": number,"previous_percent": number,"producer_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by_admin_id": string,"id"?: string,"new_percent": number,"previous_percent": number,"producer_id": string
                  }
                  Update: {
                    "changed_at"?: string,"changed_by_admin_id"?: string,"id"?: string,"new_percent"?: number,"previous_percent"?: number,"producer_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "producer_fee_rate_changes_changed_by_admin_id_fkey"
      columns: ["changed_by_admin_id"]
isOneToOne: false
      referencedRelation: "admins"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "producer_fee_rate_changes_producer_id_fkey"
      columns: ["producer_id"]
isOneToOne: false
      referencedRelation: "producers"
      referencedColumns: ["id"]
    }
                  ]
                },"producer_invitations": {
                  Row: {
                    "accepted_at": string | null,"cancelled_at": string | null,"created_at": string,"email": string | null,"id": string,"invited_by_admin_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"cancelled_at"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"invited_by_admin_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"cancelled_at"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"invited_by_admin_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "producer_invitations_invited_by_admin_id_fkey"
      columns: ["invited_by_admin_id"]
isOneToOne: false
      referencedRelation: "admins"
      referencedColumns: ["id"]
    }
                  ]
                },"producer_profiles": {
                  Row: {
                    "address_line": string | null,"building": string | null,"display_name": string | null,"introduction": string | null,"phone": string | null,"postal_code": string | null,"prefecture_code": number | null,"producer_id": string,"representative_name": string | null,"seller_name": string | null,"seller_type": string | null,"shipping_prefecture_code": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line"?: string | null,"building"?: string | null,"display_name"?: string | null,"introduction"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"prefecture_code"?: number | null,"producer_id": string,"representative_name"?: string | null,"seller_name"?: string | null,"seller_type"?: string | null,"shipping_prefecture_code"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "address_line"?: string | null,"building"?: string | null,"display_name"?: string | null,"introduction"?: string | null,"phone"?: string | null,"postal_code"?: string | null,"prefecture_code"?: number | null,"producer_id"?: string,"representative_name"?: string | null,"seller_name"?: string | null,"seller_type"?: string | null,"shipping_prefecture_code"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "producer_profiles_producer_id_fkey"
      columns: ["producer_id"]
isOneToOne: true
      referencedRelation: "producers"
      referencedColumns: ["id"]
    }
                  ]
                },"producer_stripe_notices": {
                  Row: {
                    "created_at": string,"notification_id": string,"payments_enabled": boolean,"payouts_enabled": boolean,"producer_id": string,"requirements_deadline": string | null,"requirements_due": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"notification_id": string,"payments_enabled": boolean,"payouts_enabled": boolean,"producer_id": string,"requirements_deadline"?: string | null,"requirements_due": boolean
                  }
                  Update: {
                    "created_at"?: string,"notification_id"?: string,"payments_enabled"?: boolean,"payouts_enabled"?: boolean,"producer_id"?: string,"requirements_deadline"?: string | null,"requirements_due"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "producer_stripe_notices_notification_id_fkey"
      columns: ["notification_id"]
isOneToOne: true
      referencedRelation: "sent_notifications"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "producer_stripe_notices_producer_id_fkey"
      columns: ["producer_id"]
isOneToOne: false
      referencedRelation: "producers"
      referencedColumns: ["id"]
    }
                  ]
                },"producers": {
                  Row: {
                    "application_fee_percent": number,"created_at": string,"id": string,"invitation_id": string,"member_id": string,"removed_at": string | null,"stripe_account_attempted_at": string | null,"stripe_account_id": string | null,"stripe_checked_at": string | null,"stripe_payments_enabled": boolean,"stripe_payouts_enabled": boolean,"stripe_requirements_deadline": string | null,"stripe_requirements_due": boolean,"stripe_state_version": number,"terms_agreed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_fee_percent"?: number,"created_at"?: string,"id"?: string,"invitation_id": string,"member_id": string,"removed_at"?: string | null,"stripe_account_attempted_at"?: string | null,"stripe_account_id"?: string | null,"stripe_checked_at"?: string | null,"stripe_payments_enabled"?: boolean,"stripe_payouts_enabled"?: boolean,"stripe_requirements_deadline"?: string | null,"stripe_requirements_due"?: boolean,"stripe_state_version"?: number,"terms_agreed_at": string
                  }
                  Update: {
                    "application_fee_percent"?: number,"created_at"?: string,"id"?: string,"invitation_id"?: string,"member_id"?: string,"removed_at"?: string | null,"stripe_account_attempted_at"?: string | null,"stripe_account_id"?: string | null,"stripe_checked_at"?: string | null,"stripe_payments_enabled"?: boolean,"stripe_payouts_enabled"?: boolean,"stripe_requirements_deadline"?: string | null,"stripe_requirements_due"?: boolean,"stripe_state_version"?: number,"terms_agreed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "producers_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: true
      referencedRelation: "producer_invitations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "producers_member_id_fkey"
      columns: ["member_id"]
isOneToOne: true
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"second_factor_removals": {
                  Row: {
                    "id": string,"removed_admin_id": string | null,"removed_at": string,"removed_by_admin_id": string,"removed_member_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"removed_admin_id"?: string | null,"removed_at"?: string,"removed_by_admin_id": string,"removed_member_id"?: string | null
                  }
                  Update: {
                    "id"?: string,"removed_admin_id"?: string | null,"removed_at"?: string,"removed_by_admin_id"?: string,"removed_member_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "second_factor_removals_removed_admin_id_fkey"
      columns: ["removed_admin_id"]
isOneToOne: false
      referencedRelation: "admins"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "second_factor_removals_removed_by_admin_id_fkey"
      columns: ["removed_by_admin_id"]
isOneToOne: false
      referencedRelation: "admins"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "second_factor_removals_removed_member_id_fkey"
      columns: ["removed_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"sent_notifications": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"recipient_admin_id": string | null,"recipient_link_id": string | null,"recipient_member_id": string | null,"recipient_producer_id": string | null,"second_factor_id": string | null,"second_factor_removal_id": string | null,"sent_at": string | null,"skipped_at": string | null,"undelivered_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"kind": string,"recipient_admin_id"?: string | null,"recipient_link_id"?: string | null,"recipient_member_id"?: string | null,"recipient_producer_id"?: string | null,"second_factor_id"?: string | null,"second_factor_removal_id"?: string | null,"sent_at"?: string | null,"skipped_at"?: string | null,"undelivered_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"recipient_admin_id"?: string | null,"recipient_link_id"?: string | null,"recipient_member_id"?: string | null,"recipient_producer_id"?: string | null,"second_factor_id"?: string | null,"second_factor_removal_id"?: string | null,"sent_at"?: string | null,"skipped_at"?: string | null,"undelivered_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sent_notifications_recipient_admin_id_fkey"
      columns: ["recipient_admin_id"]
isOneToOne: false
      referencedRelation: "admins"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_notifications_recipient_link_id_fkey"
      columns: ["recipient_link_id"]
isOneToOne: false
      referencedRelation: "expiring_links"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_notifications_recipient_member_id_fkey"
      columns: ["recipient_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_notifications_recipient_producer_id_fkey"
      columns: ["recipient_producer_id"]
isOneToOne: false
      referencedRelation: "producers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_notifications_second_factor_removal_id_fkey"
      columns: ["second_factor_removal_id"]
isOneToOne: true
      referencedRelation: "second_factor_removals"
      referencedColumns: ["id"]
    }
                  ]
                },"shipping_methods": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"sort_order": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"shipping_rates": {
                  Row: {
                    "amount": number,"from_zone_id": string,"shipping_method_id": string,"to_zone_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"from_zone_id": string,"shipping_method_id": string,"to_zone_id": string
                  }
                  Update: {
                    "amount"?: number,"from_zone_id"?: string,"shipping_method_id"?: string,"to_zone_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shipping_rates_from_zone_id_fkey"
      columns: ["from_zone_id"]
isOneToOne: false
      referencedRelation: "shipping_zones"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipping_rates_shipping_method_id_fkey"
      columns: ["shipping_method_id"]
isOneToOne: false
      referencedRelation: "shipping_methods"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shipping_rates_to_zone_id_fkey"
      columns: ["to_zone_id"]
isOneToOne: false
      referencedRelation: "shipping_zones"
      referencedColumns: ["id"]
    }
                  ]
                },"shipping_table_revision": {
                  Row: {
                    "id": boolean,"revision": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: boolean,"revision"?: number
                  }
                  Update: {
                    "id"?: boolean,"revision"?: number
                  }
                  Relationships: [
                    
                  ]
                },"shipping_zone_prefectures": {
                  Row: {
                    "prefecture_code": number,"zone_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "prefecture_code": number,"zone_id": string
                  }
                  Update: {
                    "prefecture_code"?: number,"zone_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shipping_zone_prefectures_zone_id_fkey"
      columns: ["zone_id"]
isOneToOne: false
      referencedRelation: "shipping_zones"
      referencedColumns: ["id"]
    }
                  ]
                },"shipping_zones": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"sort_order": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "account_active_account_kind":
{ Args: { "p_auth_user_id": string }; Returns: string
                           },
"account_admin_remove_second_factors":
{ Args: { "p_auth_user_id": string,"p_producer_id": string,"p_session_id": string }; Returns: Database["public"]['CompositeTypes']["account_second_factor_completion"]
                          SetofOptions: {
        from: "*"
        to: "account_second_factor_completion"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_check_password_reset_link":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"account_check_second_factor_link":
{ Args: { "p_token_hash": string }; Returns: Database["public"]['CompositeTypes']["account_second_factor_link"]
                          SetofOptions: {
        from: "*"
        to: "account_second_factor_link"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_claim_password_reset":
{ Args: { "p_token_hash": string }; Returns: Database["public"]['CompositeTypes']["account_password_reset_claim"]
                          SetofOptions: {
        from: "*"
        to: "account_password_reset_claim"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_complete_second_factor":
{ Args: { "p_auth_user_id": string,"p_email_key": string,"p_link_token_hash"?: string,"p_session_id": string }; Returns: Database["public"]['CompositeTypes']["account_second_factor_completion"]
                          SetofOptions: {
        from: "*"
        to: "account_second_factor_completion"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_confirm_registration":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"account_current_login_status":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['CompositeTypes']["account_login_status"]
                          SetofOptions: {
        from: "*"
        to: "account_login_status"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_current_member_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"account_current_verified_factor_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"account_delete_expired_pending_logins":
{ Args: { "p_limit": number }; Returns: number
                           },
"account_delete_idle_login_throttles":
{ Args: { "p_limit": number }; Returns: number
                           },
"account_end_current_login":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"account_find_registration_target":
{ Args: { "p_email": string }; Returns: Database["public"]['CompositeTypes']["account_registration_target"]
                          SetofOptions: {
        from: "*"
        to: "account_registration_target"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_finish_password_reset":
{ Args: { "p_auth_user_id": string,"p_email_key": string,"p_marker_hash": string }; Returns: undefined
                           },
"account_finish_second_factor_addition":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: Database["public"]['CompositeTypes']["account_second_factor_completion"]
                          SetofOptions: {
        from: "*"
        to: "account_second_factor_completion"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_list_expired_applications":
{ Args: { "p_limit": number }; Returns: string[]
                           },
"account_list_producer_second_factor_removals":
{ Args: { "p_producer_id": string }; Returns: {
              "removed_at": string,"removed_by_email": string
            }[]
                           },
"account_list_withdrawn_accounts":
{ Args: { "p_limit": number }; Returns: string[]
                           },
"account_lock_active_account":
{ Args: { "p_auth_user_id": string }; Returns: string
                           },
"account_lock_signed_in_session":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: boolean
                           },
"account_login_allowed":
{ Args: { "p_email_key": string,"p_marker_hash"?: string }; Returns: boolean
                           },
"account_login_is_complete":
{ Args: { "p_auth_user_id": string,"p_second_factor_verified_at": string }; Returns: boolean
                           },
"account_notification_recipient":
{ Args: { "p_auth_user_id": string }; Returns: Database["public"]['CompositeTypes']["account_notification_recipient"]
                          SetofOptions: {
        from: "*"
        to: "account_notification_recipient"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_reauthentication_valid":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: boolean
                           },
"account_record_admin_login":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: string
                           },
"account_record_login":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: string
                           },
"account_record_login_failure":
{ Args: { "p_email_key": string }; Returns: undefined
                           },
"account_record_login_success":
{ Args: { "p_auth_user_id": string,"p_email_key": string }; Returns: boolean
                           },
"account_record_password_reset":
{ Args: { "p_auth_user_id": string,"p_expires_at": string,"p_link_id": string,"p_notification_id": string,"p_token_hash": string }; Returns: boolean
                           },
"account_record_reauthentication":
{ Args: { "p_auth_user_id": string,"p_email_key": string,"p_session_id": string }; Returns: boolean
                           },
"account_record_registered_factor_notifications":
{ Args: { "p_auth_user_id": string }; Returns: (string)[]
                           },
"account_record_registration":
{ Args: { "p_auth_user_id": string,"p_expires_at": string,"p_link_id": string,"p_notification_id": string,"p_token_hash": string }; Returns: undefined
                           },
"account_record_second_factor_failure":
{ Args: { "p_email_key": string }; Returns: undefined
                           },
"account_record_second_factor_link":
{ Args: { "p_auth_user_id": string,"p_expires_at": string,"p_link_id": string,"p_notification_id": string,"p_session_id": string,"p_token_hash": string }; Returns: boolean
                           },
"account_remove_second_factor":
{ Args: { "p_auth_user_id": string,"p_email_key": string,"p_factor_id": string,"p_session_id": string }; Returns: Database["public"]['CompositeTypes']["account_second_factor_completion"]
                          SetofOptions: {
        from: "*"
        to: "account_second_factor_completion"
        isOneToOne: true
        isSetofReturn: false
      } },
"account_requires_second_factor":
{ Args: { "p_auth_user_id": string }; Returns: boolean
                           },
"account_second_factor_allowed":
{ Args: { "p_email_key": string }; Returns: boolean
                           },
"account_verified_factor_count":
{ Args: { "p_auth_user_id": string }; Returns: number
                           },
"account_withdraw_member":
{ Args: { "p_auth_user_id": string,"p_email_key": string,"p_session_id": string }; Returns: string
                           },
"account_withdrawal_allowed":
{ Args: { "p_member_id": string }; Returns: boolean
                           },
"admin_create_first_owner":
{ Args: { "p_auth_user_id": string }; Returns: string
                           },
"admin_find_account":
{ Args: { "p_auth_user_id": string }; Returns: Database["public"]['CompositeTypes']["admin_account"]
                          SetofOptions: {
        from: "*"
        to: "admin_account"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_lock_active_account":
{ Args: { "p_auth_user_id": string }; Returns: boolean
                           },
"auth_send_email_hook":
{ Args: { "event": Json }; Returns: Json
                           },
"member_add_address":
{ Args: { "p_address_line": string,"p_building"?: string,"p_make_default": boolean,"p_phone": string,"p_postal_code": string,"p_prefecture_code": number,"p_recipient_name": string }; Returns: Database["public"]['CompositeTypes']["member_address_result"]
                          SetofOptions: {
        from: "*"
        to: "member_address_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"member_delete_address":
{ Args: { "p_address_id": string }; Returns: Database["public"]['CompositeTypes']["member_address_result"]
                          SetofOptions: {
        from: "*"
        to: "member_address_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"member_set_default_address":
{ Args: { "p_address_id": string }; Returns: Database["public"]['CompositeTypes']["member_address_result"]
                          SetofOptions: {
        from: "*"
        to: "member_address_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"member_update_address":
{ Args: { "p_address_id": string,"p_address_line": string,"p_building"?: string,"p_make_default": boolean,"p_phone": string,"p_postal_code": string,"p_prefecture_code": number,"p_recipient_name": string }; Returns: Database["public"]['CompositeTypes']["member_address_result"]
                          SetofOptions: {
        from: "*"
        to: "member_address_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"notification_list_unsent":
{ Args: { "p_limit": number }; Returns: {
              "created_at": string,
"id": string,
"kind": string,
"recipient_admin_id": string | null,
"recipient_link_id": string | null,
"recipient_member_id": string | null,
"recipient_producer_id": string | null,
"second_factor_id": string | null,
"second_factor_removal_id": string | null,
"sent_at": string | null,
"skipped_at": string | null,
"undelivered_at": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "sent_notifications"
        isOneToOne: false
        isSetofReturn: true
      } },
"notification_record_already_registered":
{ Args: { "p_member_id": string,"p_notification_id": string }; Returns: undefined
                           },
"notification_record_member_registration_refused":
{ Args: { "p_admin_id": string,"p_notification_id": string }; Returns: undefined
                           },
"producer_accept_invitation":
{ Args: { "p_auth_user_id"?: string,"p_token_hash": string }; Returns: string
                           },
"producer_cancel_invitation":
{ Args: { "p_auth_user_id": string,"p_invitation_id": string,"p_session_id": string }; Returns: string
                           },
"producer_change_fee_rate":
{ Args: { "p_auth_user_id": string,"p_percent": number,"p_producer_id": string,"p_session_id": string }; Returns: string
                           },
"producer_check_invitation_link":
{ Args: { "p_token_hash": string }; Returns: Database["public"]['CompositeTypes']["producer_invitation_link_check"]
                          SetofOptions: {
        from: "*"
        to: "producer_invitation_link_check"
        isOneToOne: true
        isSetofReturn: false
      } },
"producer_claim_pending_stripe_accounts":
{ Args: { "p_limit": number,"p_producer_id"?: string }; Returns: string[]
                           },
"producer_claim_stripe_account_checks":
{ Args: { "p_limit": number }; Returns: string[]
                           },
"producer_find_by_invitation_token":
{ Args: { "p_token_hash": string }; Returns: string
                           },
"producer_get_detail":
{ Args: { "p_producer_id": string }; Returns: {
              "application_fee_percent": number,"email": string,"producer_id": string,"removed_at": string,"role_granted_at": string,"stripe_account_id": string,"stripe_checked_at": string,"stripe_payments_enabled": boolean,"stripe_payouts_enabled": boolean,"stripe_requirements_deadline": string,"stripe_requirements_due": boolean,"terms_agreed_at": string,"viewer_is_owner": boolean
            }[]
                           },
"producer_has_active_role":
{ Args: { "p_member_id": string }; Returns: boolean
                           },
"producer_invitation_status":
{ Args: { "p_invitation_id": string,"p_link_id": string }; Returns: string
                           },
"producer_is_admin_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"producer_is_producer_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"producer_issue_invitation_link":
{ Args: { "p_expires_at": string,"p_invitation_id": string,"p_link_id": string,"p_notification_id": string,"p_token_hash": string }; Returns: undefined
                           },
"producer_list_fee_rate_changes":
{ Args: { "p_producer_id": string }; Returns: {
              "changed_at": string,"changed_by_email": string,"new_percent": number,"previous_percent": number
            }[]
                           },
"producer_list_open_invitations":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"invitation_id": string,"invited_at": string,"last_sent_at": string
            }[]
                           },
"producer_list_producers":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"producer_id": string,"removed_at": string,"role_granted_at": string
            }[]
                           },
"producer_lock_active_member":
{ Args: { "p_producer_id": string }; Returns: string
                           },
"producer_lock_signed_in_admin":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: string
                           },
"producer_lock_signed_in_owner":
{ Args: { "p_auth_user_id": string,"p_session_id": string }; Returns: string
                           },
"producer_member_id":
{ Args: { "p_producer_id": string }; Returns: string
                           },
"producer_record_stripe_account":
{ Args: { "p_account_id": string,"p_producer_id": string }; Returns: string
                           },
"producer_reissue_invitation_link":
{ Args: { "p_expires_at": string,"p_link_id": string,"p_new_token_hash": string,"p_notification_id": string,"p_token_hash": string }; Returns: string
                           },
"producer_resend_invitation":
{ Args: { "p_auth_user_id": string,"p_expires_at": string,"p_invitation_id": string,"p_link_id": string,"p_notification_id": string,"p_session_id": string,"p_token_hash": string }; Returns: string
                           },
"producer_save_legal_notice":
{ Args: { "p_address_line": string,"p_building"?: string,"p_phone": string,"p_postal_code": string,"p_prefecture_code": number,"p_representative_name"?: string,"p_seller_name": string,"p_seller_type": string }; Returns: string
                           },
"producer_save_page":
{ Args: { "p_display_name"?: string,"p_introduction"?: string }; Returns: string
                           },
"producer_save_shipping_origin":
{ Args: { "p_prefecture_code": number }; Returns: string
                           },
"producer_send_invitation":
{ Args: { "p_auth_user_id": string,"p_email": string,"p_expires_at": string,"p_link_id": string,"p_notification_id": string,"p_session_id": string,"p_token_hash": string }; Returns: string
                           },
"producer_sync_stripe_account":
{ Args: { "p_deadline"?: string,"p_expected_version": number,"p_notification_id": string,"p_payments_enabled": boolean,"p_payouts_enabled"?: boolean,"p_producer_id": string,"p_requirements_due": boolean }; Returns: string
                           },
"product_delete_shipping_method":
{ Args: { "p_auth_user_id": string,"p_revision": number,"p_session_id": string,"p_shipping_method_id": string }; Returns: string
                           },
"product_delete_shipping_zone":
{ Args: { "p_auth_user_id": string,"p_revision": number,"p_session_id": string,"p_zone_id": string }; Returns: string
                           },
"product_replace_shipping_rates":
{ Args: { "p_auth_user_id": string,"p_rates": Json,"p_revision": number,"p_session_id": string,"p_shipping_method_id": string }; Returns: string
                           },
"product_replace_shipping_zone_prefectures":
{ Args: { "p_assignments": Json,"p_auth_user_id": string,"p_revision": number,"p_session_id": string }; Returns: string
                           },
"product_save_shipping_method":
{ Args: { "p_auth_user_id": string,"p_name": string,"p_revision": number,"p_session_id": string,"p_shipping_method_id": string,"p_sort_order": number }; Returns: string
                           },
"product_save_shipping_zone":
{ Args: { "p_auth_user_id": string,"p_name": string,"p_revision": number,"p_session_id": string,"p_sort_order": number,"p_zone_id": string }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            "account_login_status": {
                        "status": string | null,"account_kind": string | null
                      },"account_notification_recipient": {
                        "member_id": string | null,"admin_id": string | null
                      },"account_password_reset_claim": {
                        "status": string | null,"auth_user_id": string | null,"email": string | null,"account_kind": string | null
                      },"account_registration_target": {
                        "kind": string | null,"auth_user_id": string | null,"member_id": string | null,"admin_id": string | null
                      },"account_second_factor_completion": {
                        "status": string | null,"notification_ids": (string)[] | null
                      },"account_second_factor_link": {
                        "status": string | null,"auth_user_id": string | null
                      },"admin_account": {
                        "admin_id": string | null,"role": string | null,"removed_at": string | null
                      },"member_address_result": {
                        "status": string | null,"address_id": string | null
                      },"producer_invitation_link_check": {
                        "status": string | null,"email": string | null,"has_member": boolean | null
                      }
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
