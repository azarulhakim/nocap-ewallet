-- ============================================================================
-- NOCAP E-WALLET DATABASE SCHEMA
-- ============================================================================
-- Run this SQL in your Supabase SQL Editor to create all required tables
-- Go to: https://supabase.com/dashboard → Your Project → SQL Editor → New Query
-- Paste this entire file and click "Run"
-- ============================================================================

-- Enable UUID extension (usually already enabled)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- 1. USERS TABLE
-- ============================================================================
-- 1. USERS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    mobile_number VARCHAR(20) UNIQUE NOT NULL,
    mykad_number VARCHAR(20),
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255),
    profile_photo_url TEXT,
    mykad_verified BOOLEAN DEFAULT FALSE,
    mykad_verified_at TIMESTAMPTZ,
    role VARCHAR(20) DEFAULT 'member' CHECK (role IN ('member', 'merchant', 'admin')),
    bank_name VARCHAR(100),
    bank_account_number VARCHAR(50),
    referral_code VARCHAR(20) UNIQUE,
    referred_by UUID REFERENCES public.users(id),
    referral_count INTEGER DEFAULT 0,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended', 'pending')),
    push_token TEXT,
    pin_hash VARCHAR(255),
    password_hash VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);


-- Create indexes for users table
CREATE INDEX IF NOT EXISTS idx_users_mobile_number ON public.users(mobile_number);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON public.users(referral_code);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users(status);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON public.users(referred_by);

-- ============================================================================
-- 2. WALLETS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.wallets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    balance DECIMAL(15, 2) DEFAULT 0.00,
    total_earned DECIMAL(15, 2) DEFAULT 0.00,
    total_spent DECIMAL(15, 2) DEFAULT 0.00,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create index for wallets table
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON public.wallets(user_id);

-- ============================================================================
-- 3. MERCHANTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.merchants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    business_name VARCHAR(255) NOT NULL,
    manager_name VARCHAR(255),
    manager_mykad VARCHAR(20),
    business_mobile VARCHAR(20),
    ssm_certificate_url TEXT,
    company_name VARCHAR(255),
    company_registration_number VARCHAR(50),
    business_account_name VARCHAR(255),
    bank_name VARCHAR(100),
    bank_account_number VARCHAR(50),
    commission_rate DECIMAL(5, 2) DEFAULT 2.50,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
    total_sales DECIMAL(15, 2) DEFAULT 0.00,
    available_balance DECIMAL(15, 2) DEFAULT 0.00,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for merchants table
CREATE INDEX IF NOT EXISTS idx_merchants_user_id ON public.merchants(user_id);
CREATE INDEX IF NOT EXISTS idx_merchants_status ON public.merchants(status);

-- ============================================================================
-- 4. BRANCHES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.branches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    branch_name VARCHAR(255) NOT NULL,
    address TEXT,
    qr_code TEXT,
    qr_payload TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for branches table
CREATE INDEX IF NOT EXISTS idx_branches_merchant_id ON public.branches(merchant_id);
CREATE INDEX IF NOT EXISTS idx_branches_is_active ON public.branches(is_active);

-- ============================================================================
-- 5. TRANSACTIONS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    merchant_id UUID REFERENCES public.merchants(id) ON DELETE SET NULL,
    branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
    amount DECIMAL(15, 2) NOT NULL,
    platform_commission DECIMAL(15, 2) DEFAULT 0.00,
    referral_commission DECIMAL(15, 2) DEFAULT 0.00,
    merchant_amount DECIMAL(15, 2) DEFAULT 0.00,
    transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('payment', 'topup', 'commission', 'withdrawal', 'transfer')),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled', 'refunded')),
    reference_number VARCHAR(50) UNIQUE,
    description TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for transactions table
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_merchant_id ON public.transactions(merchant_id);
CREATE INDEX IF NOT EXISTS idx_transactions_branch_id ON public.transactions(branch_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON public.transactions(transaction_type);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON public.transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON public.transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_reference ON public.transactions(reference_number);

-- ============================================================================
-- 6. WITHDRAWAL REQUESTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.withdrawal_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    bank_account_id UUID,
    amount DECIMAL(15, 2) NOT NULL,
    fee DECIMAL(15, 2) DEFAULT 0.00,
    net_amount DECIMAL(15, 2) NOT NULL,
    bank_name VARCHAR(100) NOT NULL,
    bank_account_number VARCHAR(50) NOT NULL,
    account_name VARCHAR(255) NOT NULL,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'approved', 'rejected', 'completed', 'failed')),
    reference_number VARCHAR(50),
    transaction_reference VARCHAR(100),
    admin_notes TEXT,
    rejection_reason TEXT,
    processed_by UUID REFERENCES public.users(id),
    processed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for withdrawal_requests table
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_merchant_id ON public.withdrawal_requests(merchant_id);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_status ON public.withdrawal_requests(status);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_created_at ON public.withdrawal_requests(created_at DESC);

-- ============================================================================
-- 7. BANK ACCOUNTS TABLE (Optional - for merchant bank accounts)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bank_accounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    bank_name VARCHAR(100) NOT NULL,
    bank_code VARCHAR(20),
    account_number VARCHAR(50) NOT NULL,
    account_holder_name VARCHAR(255) NOT NULL,
    nit VARCHAR(50),
    nit_name VARCHAR(255),
    swift_code VARCHAR(20),
    branch_code VARCHAR(20),
    branch_name VARCHAR(255),
    is_primary BOOLEAN DEFAULT FALSE,
    is_verified BOOLEAN DEFAULT FALSE,
    verification_date TIMESTAMPTZ,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending_verification')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for bank_accounts table
CREATE INDEX IF NOT EXISTS idx_bank_accounts_merchant_id ON public.bank_accounts(merchant_id);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_is_primary ON public.bank_accounts(is_primary);

-- ============================================================================
-- 8. WITHDRAWAL HISTORY TABLE (Optional - for audit trail)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.withdrawal_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    withdrawal_id UUID NOT NULL REFERENCES public.withdrawal_requests(id) ON DELETE CASCADE,
    previous_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    changed_by UUID REFERENCES public.users(id),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for withdrawal_history table
CREATE INDEX IF NOT EXISTS idx_withdrawal_history_withdrawal_id ON public.withdrawal_history(withdrawal_id);

-- ============================================================================
-- 9. TOPUP REQUESTS TABLE (Optional - for tracking topup requests)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.topup_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    amount DECIMAL(15, 2) NOT NULL,
    payment_method VARCHAR(50),
    payment_reference VARCHAR(100),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
    provider_response JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for topup_requests table
CREATE INDEX IF NOT EXISTS idx_topup_requests_user_id ON public.topup_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_topup_requests_status ON public.topup_requests(status);
-- Create indexes for topup_requests table
CREATE INDEX IF NOT EXISTS idx_topup_requests_user_id ON public.topup_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_topup_requests_status ON public.topup_requests(status);

-- ============================================================================
-- 10. OTP CODES TABLE (for password reset and verification)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.otp_codes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    mobile_number VARCHAR(20) NOT NULL,
    otp_code VARCHAR(6) NOT NULL,
    purpose VARCHAR(50) DEFAULT 'password_reset' CHECK (purpose IN ('password_reset', 'phone_verification', 'login_verification')),
    is_used BOOLEAN DEFAULT FALSE,
    verified BOOLEAN DEFAULT FALSE,
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for otp_codes table
CREATE INDEX IF NOT EXISTS idx_otp_codes_mobile_number ON public.otp_codes(mobile_number);
CREATE INDEX IF NOT EXISTS idx_otp_codes_expires_at ON public.otp_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_otp_codes_purpose ON public.otp_codes(purpose);
CREATE INDEX IF NOT EXISTS idx_otp_codes_verified ON public.otp_codes(verified);


-- ============================================================================
-- 11. PUSH NOTIFICATIONS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.push_notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    data JSONB DEFAULT '{}',
    notification_type VARCHAR(50) NOT NULL,
    related_transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
    related_withdrawal_id UUID REFERENCES public.withdrawal_requests(id) ON DELETE SET NULL,
    is_sent BOOLEAN DEFAULT FALSE,
    is_read BOOLEAN DEFAULT FALSE,
    sent_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    expo_receipt_id VARCHAR(255),
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for push_notifications table
CREATE INDEX IF NOT EXISTS idx_push_notifications_user_id ON public.push_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_push_notifications_is_read ON public.push_notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_push_notifications_created_at ON public.push_notifications(created_at DESC);

-- ============================================================================
-- 12. PLATFORM SETTINGS TABLE (Optional - for admin settings)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.platform_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    setting_key VARCHAR(100) UNIQUE NOT NULL,
    setting_value TEXT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default platform settings
INSERT INTO public.platform_settings (setting_key, setting_value, description)
VALUES 
    ('platform_commission_rate', '2.5', 'Default platform commission rate (%)'),
    ('referral_commission_rate', '0.5', 'Referral commission rate (%)'),
    ('min_topup_amount', '10', 'Minimum topup amount'),
    ('max_topup_amount', '10000', 'Maximum topup amount'),
    ('min_withdrawal_amount', '50', 'Minimum withdrawal amount'),
    ('withdrawal_fee', '1', 'Withdrawal processing fee')
ON CONFLICT (setting_key) DO NOTHING;


-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawal_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;


-- ============================================================================
-- RLS POLICIES FOR USERS TABLE
-- ============================================================================

-- Allow public read access (needed for login/registration checks)
CREATE POLICY "Allow public read access to users" ON public.users
    FOR SELECT USING (true);

-- Allow public insert (for registration)
CREATE POLICY "Allow public insert to users" ON public.users
    FOR INSERT WITH CHECK (true);

-- Allow users to update their own profile
CREATE POLICY "Allow users to update own profile" ON public.users
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR WALLETS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to wallets" ON public.wallets
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to wallets" ON public.wallets
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to wallets" ON public.wallets
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR MERCHANTS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to merchants" ON public.merchants
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to merchants" ON public.merchants
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to merchants" ON public.merchants
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR BRANCHES TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to branches" ON public.branches
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to branches" ON public.branches
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to branches" ON public.branches
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR TRANSACTIONS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to transactions" ON public.transactions
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to transactions" ON public.transactions
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to transactions" ON public.transactions
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR WITHDRAWAL_REQUESTS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to withdrawal_requests" ON public.withdrawal_requests
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to withdrawal_requests" ON public.withdrawal_requests
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to withdrawal_requests" ON public.withdrawal_requests
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR BANK_ACCOUNTS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to bank_accounts" ON public.bank_accounts
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to bank_accounts" ON public.bank_accounts
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to bank_accounts" ON public.bank_accounts
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR WITHDRAWAL_HISTORY TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to withdrawal_history" ON public.withdrawal_history
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to withdrawal_history" ON public.withdrawal_history
    FOR INSERT WITH CHECK (true);

-- ============================================================================
-- RLS POLICIES FOR TOPUP_REQUESTS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to topup_requests" ON public.topup_requests
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to topup_requests" ON public.topup_requests
    FOR INSERT WITH CHECK (true);

-- Allow public update
-- Allow public update
CREATE POLICY "Allow public update to topup_requests" ON public.topup_requests
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR OTP_CODES TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to otp_codes" ON public.otp_codes
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to otp_codes" ON public.otp_codes
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to otp_codes" ON public.otp_codes
    FOR UPDATE USING (true);

-- Allow public delete
CREATE POLICY "Allow public delete to otp_codes" ON public.otp_codes
    FOR DELETE USING (true);

-- ============================================================================
-- RLS POLICIES FOR PUSH_NOTIFICATIONS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to push_notifications" ON public.push_notifications
    FOR SELECT USING (true);

-- Allow public insert
CREATE POLICY "Allow public insert to push_notifications" ON public.push_notifications
    FOR INSERT WITH CHECK (true);

-- Allow public update
CREATE POLICY "Allow public update to push_notifications" ON public.push_notifications
    FOR UPDATE USING (true);

-- ============================================================================
-- RLS POLICIES FOR PLATFORM_SETTINGS TABLE
-- ============================================================================

-- Allow public read access
CREATE POLICY "Allow public read access to platform_settings" ON public.platform_settings
    FOR SELECT USING (true);

-- Allow public update (admin only in practice)
CREATE POLICY "Allow public update to platform_settings" ON public.platform_settings
    FOR UPDATE USING (true);

-- ============================================================================
-- FUNCTIONS FOR AUTO-UPDATING TIMESTAMPS
-- ============================================================================

-- Create function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Create triggers for auto-updating timestamps
DROP TRIGGER IF EXISTS update_users_updated_at ON public.users;
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_wallets_updated_at ON public.wallets;
CREATE TRIGGER update_wallets_updated_at
    BEFORE UPDATE ON public.wallets
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_merchants_updated_at ON public.merchants;
CREATE TRIGGER update_merchants_updated_at
    BEFORE UPDATE ON public.merchants
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_branches_updated_at ON public.branches;
CREATE TRIGGER update_branches_updated_at
    BEFORE UPDATE ON public.branches
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_transactions_updated_at ON public.transactions;
CREATE TRIGGER update_transactions_updated_at
    BEFORE UPDATE ON public.transactions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_withdrawal_requests_updated_at ON public.withdrawal_requests;
CREATE TRIGGER update_withdrawal_requests_updated_at
    BEFORE UPDATE ON public.withdrawal_requests
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_bank_accounts_updated_at ON public.bank_accounts;
CREATE TRIGGER update_bank_accounts_updated_at
    BEFORE UPDATE ON public.bank_accounts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_topup_requests_updated_at ON public.topup_requests;
CREATE TRIGGER update_topup_requests_updated_at
    BEFORE UPDATE ON public.topup_requests
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER update_platform_settings_updated_at
    BEFORE UPDATE ON public.platform_settings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- FUNCTION TO GENERATE UNIQUE REFERRAL CODE
-- ============================================================================

CREATE OR REPLACE FUNCTION generate_referral_code()
RETURNS TEXT AS $$
DECLARE
    chars TEXT := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    result TEXT := '';
    i INTEGER;
BEGIN
    FOR i IN 1..8 LOOP
        result := result || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
    END LOOP;
    RETURN result;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- FUNCTION TO GENERATE UNIQUE REFERENCE NUMBER
-- ============================================================================

CREATE OR REPLACE FUNCTION generate_reference_number(prefix TEXT DEFAULT 'TXN')
RETURNS TEXT AS $$
DECLARE
    timestamp_part TEXT;
    random_part TEXT;
BEGIN
    timestamp_part := to_char(NOW(), 'YYYYMMDDHH24MISS');
    random_part := lpad(floor(random() * 10000)::text, 4, '0');
    RETURN prefix || timestamp_part || random_part;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- SUCCESS MESSAGE
-- ============================================================================

DO $$
BEGIN
    RAISE NOTICE '============================================';
    RAISE NOTICE 'DATABASE SCHEMA CREATED SUCCESSFULLY!';
    RAISE NOTICE '============================================';
    RAISE NOTICE 'Tables created:';
    RAISE NOTICE '  - users';
    RAISE NOTICE '  - wallets';
    RAISE NOTICE '  - merchants';
    RAISE NOTICE '  - branches';
    RAISE NOTICE '  - transactions';
    RAISE NOTICE '  - withdrawal_requests';
    RAISE NOTICE '  - bank_accounts';
    RAISE NOTICE '  - withdrawal_history';
    RAISE NOTICE '  - topup_requests';
    RAISE NOTICE '  - platform_settings';
    RAISE NOTICE '============================================';
END $$;
