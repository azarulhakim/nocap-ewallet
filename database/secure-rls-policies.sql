-- ============================================================================
-- SECURE ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
-- This script contains secure RLS policies for production use
-- These policies have been applied to the database
-- Run this AFTER the initial schema.sql if you need to re-apply
-- ============================================================================

-- ============================================================================
-- STEP 1: DROP ALL EXISTING PERMISSIVE POLICIES
-- ============================================================================

DROP POLICY IF EXISTS "Allow public read access to users" ON public.users;
DROP POLICY IF EXISTS "Allow public insert to users" ON public.users;
DROP POLICY IF EXISTS "Allow users to update own profile" ON public.users;

DROP POLICY IF EXISTS "Allow public read access to wallets" ON public.wallets;
DROP POLICY IF EXISTS "Allow public insert to wallets" ON public.wallets;
DROP POLICY IF EXISTS "Allow public update to wallets" ON public.wallets;

DROP POLICY IF EXISTS "Allow public read access to merchants" ON public.merchants;
DROP POLICY IF EXISTS "Allow public insert to merchants" ON public.merchants;
DROP POLICY IF EXISTS "Allow public update to merchants" ON public.merchants;

DROP POLICY IF EXISTS "Allow public read access to branches" ON public.branches;
DROP POLICY IF EXISTS "Allow public insert to branches" ON public.branches;
DROP POLICY IF EXISTS "Allow public update to branches" ON public.branches;

DROP POLICY IF EXISTS "Allow public read access to transactions" ON public.transactions;
DROP POLICY IF EXISTS "Allow public insert to transactions" ON public.transactions;
DROP POLICY IF EXISTS "Allow public update to transactions" ON public.transactions;

DROP POLICY IF EXISTS "Allow public read access to withdrawal_requests" ON public.withdrawal_requests;
DROP POLICY IF EXISTS "Allow public insert to withdrawal_requests" ON public.withdrawal_requests;
DROP POLICY IF EXISTS "Allow public update to withdrawal_requests" ON public.withdrawal_requests;

DROP POLICY IF EXISTS "Allow public read access to bank_accounts" ON public.bank_accounts;
DROP POLICY IF EXISTS "Allow public insert to bank_accounts" ON public.bank_accounts;
DROP POLICY IF EXISTS "Allow public update to bank_accounts" ON public.bank_accounts;

DROP POLICY IF EXISTS "Allow public read access to withdrawal_history" ON public.withdrawal_history;
DROP POLICY IF EXISTS "Allow public insert to withdrawal_history" ON public.withdrawal_history;

DROP POLICY IF EXISTS "Allow public read access to topup_requests" ON public.topup_requests;
DROP POLICY IF EXISTS "Allow public insert to topup_requests" ON public.topup_requests;
DROP POLICY IF EXISTS "Allow public update to topup_requests" ON public.topup_requests;

DROP POLICY IF EXISTS "Allow public read access to platform_settings" ON public.platform_settings;
DROP POLICY IF EXISTS "Allow public update to platform_settings" ON public.platform_settings;

-- ============================================================================
-- STEP 2: CREATE HELPER FUNCTIONS
-- ============================================================================

-- Function to get current user ID from request header
CREATE OR REPLACE FUNCTION get_current_user_id()
RETURNS UUID AS $$
BEGIN
    -- Try to get user_id from request header (set by authenticated edge functions)
    RETURN NULLIF(current_setting('request.headers', true)::json->>'x-user-id', '')::UUID;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check if current user is admin
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
DECLARE
    user_role TEXT;
BEGIN
    SELECT role INTO user_role FROM public.users WHERE id = get_current_user_id();
    RETURN user_role = 'admin';
EXCEPTION
    WHEN OTHERS THEN
        RETURN FALSE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check if current user is a merchant
CREATE OR REPLACE FUNCTION is_merchant()
RETURNS BOOLEAN AS $$
DECLARE
    user_role TEXT;
BEGIN
    SELECT role INTO user_role FROM public.users WHERE id = get_current_user_id();
    RETURN user_role = 'merchant';
EXCEPTION
    WHEN OTHERS THEN
        RETURN FALSE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get merchant_id for current user
CREATE OR REPLACE FUNCTION get_current_merchant_id()
RETURNS UUID AS $$
DECLARE
    merchant_uuid UUID;
BEGIN
    SELECT id INTO merchant_uuid FROM public.merchants WHERE user_id = get_current_user_id();
    RETURN merchant_uuid;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check if user owns a withdrawal request
CREATE OR REPLACE FUNCTION user_owns_withdrawal(withdrawal_uuid UUID)
RETURNS BOOLEAN AS $$
DECLARE
    owns BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.withdrawal_requests
        WHERE id = withdrawal_uuid
        AND merchant_id = get_current_merchant_id()
    ) INTO owns;
    RETURN owns;
EXCEPTION
    WHEN OTHERS THEN
        RETURN FALSE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================================
-- STEP 3: SECURE RLS POLICIES FOR USERS TABLE
-- ============================================================================
-- Policy: Users can only read/update their own profile
-- Admin: Can read/update all users
-- Public: Can read for login verification (before authentication)

CREATE POLICY "users_select_policy" ON public.users
    FOR SELECT USING (
        id = get_current_user_id()        -- Own profile
        OR is_admin()                      -- Admin can see all
        OR get_current_user_id() IS NULL   -- Allow login checks (before user is authenticated)
    );

CREATE POLICY "users_insert_policy" ON public.users
    FOR INSERT WITH CHECK (
        get_current_user_id() IS NULL      -- Only allow insert for unauthenticated (registration)
        OR is_admin()                       -- Admin can create users
    );

CREATE POLICY "users_update_policy" ON public.users
    FOR UPDATE USING (
        id = get_current_user_id()         -- Own profile
        OR is_admin()                       -- Admin can update any
    );

CREATE POLICY "users_delete_policy" ON public.users
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 4: SECURE RLS POLICIES FOR WALLETS TABLE
-- ============================================================================
-- Policy: Users can only access their own wallet
-- Admin: Can access all wallets
-- Note: Balance updates should happen through edge functions with service role

CREATE POLICY "wallets_select_policy" ON public.wallets
    FOR SELECT USING (
        user_id = get_current_user_id()    -- Own wallet
        OR is_admin()                       -- Admin can see all
    );

CREATE POLICY "wallets_insert_policy" ON public.wallets
    FOR INSERT WITH CHECK (
        user_id = get_current_user_id()    -- Own wallet during registration
        OR get_current_user_id() IS NULL    -- During registration
        OR is_admin()                       -- Admin can create wallets
    );

CREATE POLICY "wallets_update_policy" ON public.wallets
    FOR UPDATE USING (
        user_id = get_current_user_id()    -- Own wallet
        OR is_admin()                       -- Admin can update any
    );

CREATE POLICY "wallets_delete_policy" ON public.wallets
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 5: SECURE RLS POLICIES FOR MERCHANTS TABLE
-- ============================================================================
-- Policy: Merchants can only see their own merchant record
-- Admin: Can see all merchants
-- Public: Can see approved merchants (for QR payments)

CREATE POLICY "merchants_select_policy" ON public.merchants
    FOR SELECT USING (
        user_id = get_current_user_id()    -- Own merchant profile
        OR is_admin()                       -- Admin can see all
        OR status = 'approved'              -- Public can see approved merchants for payments
    );

CREATE POLICY "merchants_insert_policy" ON public.merchants
    FOR INSERT WITH CHECK (
        user_id = get_current_user_id()    -- Creating own merchant profile
        OR is_admin()                       -- Admin can create merchant profiles
    );

CREATE POLICY "merchants_update_policy" ON public.merchants
    FOR UPDATE USING (
        user_id = get_current_user_id()    -- Own merchant profile
        OR is_admin()                       -- Admin can update any (for approval/rejection)
    );

CREATE POLICY "merchants_delete_policy" ON public.merchants
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 6: SECURE RLS POLICIES FOR BRANCHES TABLE
-- ============================================================================
-- Policy: Merchants can only see their own branches
-- Admin: Can see all branches
-- Public: Can see active branches (for QR payments)

CREATE POLICY "branches_select_policy" ON public.branches
    FOR SELECT USING (
        merchant_id = get_current_merchant_id()  -- Own branches
        OR is_admin()                             -- Admin can see all
        OR is_active = true                       -- Public can see active branches for QR payments
    );

CREATE POLICY "branches_insert_policy" ON public.branches
    FOR INSERT WITH CHECK (
        merchant_id = get_current_merchant_id()  -- Creating own branch
        OR is_admin()                             -- Admin can create branches
    );

CREATE POLICY "branches_update_policy" ON public.branches
    FOR UPDATE USING (
        merchant_id = get_current_merchant_id()  -- Own branches
        OR is_admin()                             -- Admin can update any
    );

CREATE POLICY "branches_delete_policy" ON public.branches
    FOR DELETE USING (
        merchant_id = get_current_merchant_id()  -- Own branches
        OR is_admin()                             -- Admin can delete any
    );

-- ============================================================================
-- STEP 7: SECURE RLS POLICIES FOR TRANSACTIONS TABLE
-- ============================================================================
-- Policy: Users can see their own transactions
-- Merchants: Can see transactions involving their merchant
-- Admin: Can see all transactions

CREATE POLICY "transactions_select_policy" ON public.transactions
    FOR SELECT USING (
        user_id = get_current_user_id()            -- Own transactions (as payer)
        OR merchant_id = get_current_merchant_id()  -- Transactions to own merchant
        OR is_admin()                               -- Admin can see all
    );

CREATE POLICY "transactions_insert_policy" ON public.transactions
    FOR INSERT WITH CHECK (
        user_id = get_current_user_id()            -- Creating own transaction
        OR is_admin()                               -- Admin can create transactions
    );

CREATE POLICY "transactions_update_policy" ON public.transactions
    FOR UPDATE USING (is_admin());

CREATE POLICY "transactions_delete_policy" ON public.transactions
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 8: SECURE RLS POLICIES FOR WITHDRAWAL_REQUESTS TABLE
-- ============================================================================
-- Policy: Merchants can see their own withdrawal requests
-- Admin: Can see all and update status (approve/reject)

CREATE POLICY "withdrawal_requests_select_policy" ON public.withdrawal_requests
    FOR SELECT USING (
        merchant_id = get_current_merchant_id()    -- Own withdrawal requests
        OR is_admin()                               -- Admin can see all
    );

CREATE POLICY "withdrawal_requests_insert_policy" ON public.withdrawal_requests
    FOR INSERT WITH CHECK (
        merchant_id = get_current_merchant_id()    -- Creating own withdrawal request
        OR is_admin()                               -- Admin can create withdrawal requests
    );

CREATE POLICY "withdrawal_requests_update_policy" ON public.withdrawal_requests
    FOR UPDATE USING (is_admin());

CREATE POLICY "withdrawal_requests_delete_policy" ON public.withdrawal_requests
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 9: SECURE RLS POLICIES FOR BANK_ACCOUNTS TABLE
-- ============================================================================
-- Policy: Merchants can only see their own bank accounts
-- Admin: Can see all bank accounts

CREATE POLICY "bank_accounts_select_policy" ON public.bank_accounts
    FOR SELECT USING (
        merchant_id = get_current_merchant_id()    -- Own bank accounts
        OR is_admin()                               -- Admin can see all
    );

CREATE POLICY "bank_accounts_insert_policy" ON public.bank_accounts
    FOR INSERT WITH CHECK (
        merchant_id = get_current_merchant_id()    -- Creating own bank account
        OR is_admin()                               -- Admin can create bank accounts
    );

CREATE POLICY "bank_accounts_update_policy" ON public.bank_accounts
    FOR UPDATE USING (
        merchant_id = get_current_merchant_id()    -- Own bank accounts
        OR is_admin()                               -- Admin can update any
    );

CREATE POLICY "bank_accounts_delete_policy" ON public.bank_accounts
    FOR DELETE USING (
        merchant_id = get_current_merchant_id()    -- Own bank accounts
        OR is_admin()                               -- Admin can delete any
    );

-- ============================================================================
-- STEP 10: SECURE RLS POLICIES FOR WITHDRAWAL_HISTORY TABLE
-- ============================================================================
-- Policy: Immutable audit trail - only admins can insert
-- Merchants: Can see history for their own withdrawal requests

CREATE POLICY "withdrawal_history_select_policy" ON public.withdrawal_history
    FOR SELECT USING (
        user_owns_withdrawal(withdrawal_id)
        OR is_admin()
    );

CREATE POLICY "withdrawal_history_insert_policy" ON public.withdrawal_history
    FOR INSERT WITH CHECK (is_admin());

CREATE POLICY "withdrawal_history_update_policy" ON public.withdrawal_history
    FOR UPDATE USING (false);  -- No updates allowed (immutable)

CREATE POLICY "withdrawal_history_delete_policy" ON public.withdrawal_history
    FOR DELETE USING (false);  -- No deletes allowed (immutable)

-- ============================================================================
-- STEP 11: SECURE RLS POLICIES FOR TOPUP_REQUESTS TABLE
-- ============================================================================
-- Policy: Users can see their own topup requests
-- Admin: Can see all and update status

CREATE POLICY "topup_requests_select_policy" ON public.topup_requests
    FOR SELECT USING (
        user_id = get_current_user_id()            -- Own topup requests
        OR is_admin()                               -- Admin can see all
    );

CREATE POLICY "topup_requests_insert_policy" ON public.topup_requests
    FOR INSERT WITH CHECK (
        user_id = get_current_user_id()            -- Creating own topup request
        OR is_admin()                               -- Admin can create topup requests
    );

CREATE POLICY "topup_requests_update_policy" ON public.topup_requests
    FOR UPDATE USING (is_admin());

CREATE POLICY "topup_requests_delete_policy" ON public.topup_requests
    FOR DELETE USING (is_admin());

-- ============================================================================
-- STEP 12: SECURE RLS POLICIES FOR PLATFORM_SETTINGS TABLE
-- ============================================================================
-- Policy: Everyone can read settings (needed for app configuration)
-- Admin: Only admins can modify settings

CREATE POLICY "platform_settings_select_policy" ON public.platform_settings
    FOR SELECT USING (true);  -- Public read for app configuration

CREATE POLICY "platform_settings_insert_policy" ON public.platform_settings
    FOR INSERT WITH CHECK (is_admin());

CREATE POLICY "platform_settings_update_policy" ON public.platform_settings
    FOR UPDATE USING (is_admin());

CREATE POLICY "platform_settings_delete_policy" ON public.platform_settings
    FOR DELETE USING (is_admin());

-- ============================================================================
-- SECURITY NOTES
-- ============================================================================
-- 
-- 1. EDGE FUNCTIONS: All edge functions should use the service role key which
--    bypasses RLS. This allows them to perform operations on behalf of users
--    after validating their session.
--
-- 2. USER IDENTIFICATION: The get_current_user_id() function reads from the
--    x-user-id header. Edge functions should set this header after validating
--    the user's session token.
--
-- 3. BALANCE UPDATES: Wallet balance updates should ONLY happen through edge
--    functions to prevent users from modifying their own balance directly.
--
-- 4. ADMIN OPERATIONS: Admin-only operations (like approving merchants,
--    processing withdrawals) are protected and can only be performed by
--    users with role='admin'.
--
-- 5. AUDIT TRAIL: The withdrawal_history table is immutable - no updates or
--    deletes are allowed to maintain a complete audit trail.
--
-- ============================================================================
-- POLICY SUMMARY
-- ============================================================================
--
-- | Table               | SELECT                    | INSERT              | UPDATE        | DELETE        |
-- |---------------------|---------------------------|---------------------|---------------|---------------|
-- | users               | Own + Admin + Login       | Registration + Admin| Own + Admin   | Admin only    |
-- | wallets             | Own + Admin               | Own + Reg + Admin   | Own + Admin   | Admin only    |
-- | merchants           | Own + Admin + Approved    | Own + Admin         | Own + Admin   | Admin only    |
-- | branches            | Own + Admin + Active      | Own + Admin         | Own + Admin   | Own + Admin   |
-- | transactions        | Own + Merchant + Admin    | Own + Admin         | Admin only    | Admin only    |
-- | withdrawal_requests | Own Merchant + Admin      | Own Merchant + Admin| Admin only    | Admin only    |
-- | bank_accounts       | Own Merchant + Admin      | Own Merchant + Admin| Own + Admin   | Own + Admin   |
-- | withdrawal_history  | Own Merchant + Admin      | Admin only          | Never         | Never         |
-- | topup_requests      | Own + Admin               | Own + Admin         | Admin only    | Admin only    |
-- | platform_settings   | Public                    | Admin only          | Admin only    | Admin only    |
--
-- ============================================================================
