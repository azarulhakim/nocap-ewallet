# NOCAP E-Wallet Database Migration Guide

**Version:** 1.0  
**Last Updated:** February 3, 2026  
**Purpose:** Complete database schema, functions, RLS policies, and edge functions for migration from FamousDB to Supabase DB

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Database Schema](#database-schema)
   - [Extensions](#extensions)
   - [Core Tables](#core-tables)
   - [Additional Tables](#additional-tables)
   - [Indexes](#indexes)
3. [Database Functions](#database-functions)
4. [Triggers](#triggers)
5. [Row Level Security (RLS) Policies](#row-level-security-rls-policies)
   - [Enable RLS](#enable-rls)
   - [Permissive Policies (Development)](#permissive-policies-development)
   - [Secure Policies (Production)](#secure-policies-production)
6. [Platform Settings (Default Data)](#platform-settings-default-data)
7. [Sample Test Data](#sample-test-data)
8. [Edge Functions](#edge-functions)
   - [user-login](#1-user-login)
   - [reset-password](#2-reset-password)
   - [wallet-transfer](#3-wallet-transfer)
   - [qr-payment](#4-qr-payment)
   - [split-bill](#5-split-bill)
   - [send-push-notification](#6-send-push-notification)
   - [process-withdrawal](#7-process-withdrawal)
   - [raudhahpay-topup](#8-raudhahpay-topup)
   - [merchant-register](#9-merchant-register)
   - [merchant-approval-sms](#10-merchant-approval-sms)
9. [Environment Variables / Secrets](#environment-variables--secrets)
10. [Migration Checklist](#migration-checklist)

---

## Prerequisites

- Supabase project created
- Supabase CLI installed (`npm install -g supabase`)
- Access to Supabase Dashboard SQL Editor

---

## Database Schema

### Extensions

```sql
-- Enable UUID extension (usually already enabled in Supabase)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
```

### Core Tables

#### 1. Users Table

```sql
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
```

#### 2. Wallets Table

```sql
CREATE TABLE IF NOT EXISTS public.wallets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    balance DECIMAL(15, 2) DEFAULT 0.00,
    total_earned DECIMAL(15, 2) DEFAULT 0.00,
    total_spent DECIMAL(15, 2) DEFAULT 0.00,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### 3. Merchants Table

```sql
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
```

#### 4. Branches Table

```sql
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
```

#### 5. Transactions Table

```sql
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
```

#### 6. Withdrawal Requests Table

```sql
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
```

#### 7. Bank Accounts Table

```sql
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
```

#### 8. Withdrawal History Table

```sql
CREATE TABLE IF NOT EXISTS public.withdrawal_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    withdrawal_id UUID NOT NULL REFERENCES public.withdrawal_requests(id) ON DELETE CASCADE,
    previous_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    changed_by UUID REFERENCES public.users(id),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### 9. Topup Requests Table

```sql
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
```

#### 10. OTP Codes Table

```sql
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
```

#### 11. Push Notifications Table

```sql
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
```

#### 12. Platform Settings Table

```sql
CREATE TABLE IF NOT EXISTS public.platform_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    setting_key VARCHAR(100) UNIQUE NOT NULL,
    setting_value TEXT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Additional Tables

#### 13. Split Bills Table (for bill splitting feature)

```sql
CREATE TABLE IF NOT EXISTS public.split_bills (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    creator_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    merchant_id UUID REFERENCES public.merchants(id) ON DELETE SET NULL,
    branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
    total_amount DECIMAL(15, 2) NOT NULL,
    amount_per_person DECIMAL(15, 2) NOT NULL,
    number_of_people INTEGER NOT NULL,
    share_code VARCHAR(10) UNIQUE NOT NULL,
    description TEXT,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed', 'cancelled', 'expired')),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### 14. Split Bill Participants Table

```sql
CREATE TABLE IF NOT EXISTS public.split_bill_participants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    split_bill_id UUID NOT NULL REFERENCES public.split_bills(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    amount DECIMAL(15, 2) NOT NULL,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'declined')),
    is_creator BOOLEAN DEFAULT FALSE,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(split_bill_id, user_id)
);
```

#### 15. Notifications Table (for in-app notifications)

```sql
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    data JSONB DEFAULT '{}',
    status VARCHAR(20) DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'pending')),
    is_read BOOLEAN DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

#### 16. Merchant Transactions Table (for merchant-specific transaction tracking)

```sql
CREATE TABLE IF NOT EXISTS public.merchant_transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    merchant_id UUID NOT NULL REFERENCES public.merchants(id) ON DELETE CASCADE,
    branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('sale', 'withdrawal', 'refund', 'commission')),
    amount DECIMAL(15, 2) NOT NULL,
    commission DECIMAL(15, 2) DEFAULT 0.00,
    reference_number VARCHAR(50),
    payer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    status VARCHAR(20) DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Indexes

```sql
-- Users indexes
CREATE INDEX IF NOT EXISTS idx_users_mobile_number ON public.users(mobile_number);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON public.users(referral_code);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users(status);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON public.users(referred_by);

-- Wallets indexes
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON public.wallets(user_id);

-- Merchants indexes
CREATE INDEX IF NOT EXISTS idx_merchants_user_id ON public.merchants(user_id);
CREATE INDEX IF NOT EXISTS idx_merchants_status ON public.merchants(status);

-- Branches indexes
CREATE INDEX IF NOT EXISTS idx_branches_merchant_id ON public.branches(merchant_id);
CREATE INDEX IF NOT EXISTS idx_branches_is_active ON public.branches(is_active);

-- Transactions indexes
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_merchant_id ON public.transactions(merchant_id);
CREATE INDEX IF NOT EXISTS idx_transactions_branch_id ON public.transactions(branch_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON public.transactions(transaction_type);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON public.transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON public.transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_reference ON public.transactions(reference_number);

-- Withdrawal requests indexes
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_merchant_id ON public.withdrawal_requests(merchant_id);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_status ON public.withdrawal_requests(status);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_created_at ON public.withdrawal_requests(created_at DESC);

-- Bank accounts indexes
CREATE INDEX IF NOT EXISTS idx_bank_accounts_merchant_id ON public.bank_accounts(merchant_id);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_is_primary ON public.bank_accounts(is_primary);

-- Withdrawal history indexes
CREATE INDEX IF NOT EXISTS idx_withdrawal_history_withdrawal_id ON public.withdrawal_history(withdrawal_id);

-- Topup requests indexes
CREATE INDEX IF NOT EXISTS idx_topup_requests_user_id ON public.topup_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_topup_requests_status ON public.topup_requests(status);

-- OTP codes indexes
CREATE INDEX IF NOT EXISTS idx_otp_codes_mobile_number ON public.otp_codes(mobile_number);
CREATE INDEX IF NOT EXISTS idx_otp_codes_expires_at ON public.otp_codes(expires_at);
CREATE INDEX IF NOT EXISTS idx_otp_codes_purpose ON public.otp_codes(purpose);
CREATE INDEX IF NOT EXISTS idx_otp_codes_verified ON public.otp_codes(verified);

-- Push notifications indexes
CREATE INDEX IF NOT EXISTS idx_push_notifications_user_id ON public.push_notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_push_notifications_is_read ON public.push_notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_push_notifications_created_at ON public.push_notifications(created_at DESC);

-- Split bills indexes
CREATE INDEX IF NOT EXISTS idx_split_bills_creator_id ON public.split_bills(creator_id);
CREATE INDEX IF NOT EXISTS idx_split_bills_share_code ON public.split_bills(share_code);
CREATE INDEX IF NOT EXISTS idx_split_bills_status ON public.split_bills(status);

-- Split bill participants indexes
CREATE INDEX IF NOT EXISTS idx_split_bill_participants_split_bill_id ON public.split_bill_participants(split_bill_id);
CREATE INDEX IF NOT EXISTS idx_split_bill_participants_user_id ON public.split_bill_participants(user_id);

-- Notifications indexes
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON public.notifications(is_read);

-- Merchant transactions indexes
CREATE INDEX IF NOT EXISTS idx_merchant_transactions_merchant_id ON public.merchant_transactions(merchant_id);
CREATE INDEX IF NOT EXISTS idx_merchant_transactions_branch_id ON public.merchant_transactions(branch_id);
CREATE INDEX IF NOT EXISTS idx_merchant_transactions_type ON public.merchant_transactions(type);
```

---

## Database Functions

### 1. Update Timestamp Function

```sql
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';
```

### 2. Generate Referral Code Function

```sql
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
```

### 3. Generate Reference Number Function

```sql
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
```

### 4. Get Current User ID Function (for RLS)

```sql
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
```

### 5. Is Admin Function (for RLS)

```sql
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
```

### 6. Is Merchant Function (for RLS)

```sql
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
```

### 7. Get Current Merchant ID Function (for RLS)

```sql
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
```

### 8. User Owns Withdrawal Function (for RLS)

```sql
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
```

---

## Triggers

```sql
-- Auto-update timestamps on all tables with updated_at column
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

DROP TRIGGER IF EXISTS update_split_bills_updated_at ON public.split_bills;
CREATE TRIGGER update_split_bills_updated_at
    BEFORE UPDATE ON public.split_bills
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_split_bill_participants_updated_at ON public.split_bill_participants;
CREATE TRIGGER update_split_bill_participants_updated_at
    BEFORE UPDATE ON public.split_bill_participants
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_merchant_transactions_updated_at ON public.merchant_transactions;
CREATE TRIGGER update_merchant_transactions_updated_at
    BEFORE UPDATE ON public.merchant_transactions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
```

---

## Row Level Security (RLS) Policies

### Enable RLS

```sql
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
ALTER TABLE public.split_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.split_bill_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_transactions ENABLE ROW LEVEL SECURITY;
```

### Permissive Policies (Development)

Use these for development/testing - they allow all operations:

```sql
-- ============================================================================
-- PERMISSIVE RLS POLICIES (FOR DEVELOPMENT/TESTING)
-- ============================================================================

-- Users
CREATE POLICY "Allow public read access to users" ON public.users FOR SELECT USING (true);
CREATE POLICY "Allow public insert to users" ON public.users FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow users to update own profile" ON public.users FOR UPDATE USING (true);

-- Wallets
CREATE POLICY "Allow public read access to wallets" ON public.wallets FOR SELECT USING (true);
CREATE POLICY "Allow public insert to wallets" ON public.wallets FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to wallets" ON public.wallets FOR UPDATE USING (true);

-- Merchants
CREATE POLICY "Allow public read access to merchants" ON public.merchants FOR SELECT USING (true);
CREATE POLICY "Allow public insert to merchants" ON public.merchants FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to merchants" ON public.merchants FOR UPDATE USING (true);

-- Branches
CREATE POLICY "Allow public read access to branches" ON public.branches FOR SELECT USING (true);
CREATE POLICY "Allow public insert to branches" ON public.branches FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to branches" ON public.branches FOR UPDATE USING (true);

-- Transactions
CREATE POLICY "Allow public read access to transactions" ON public.transactions FOR SELECT USING (true);
CREATE POLICY "Allow public insert to transactions" ON public.transactions FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to transactions" ON public.transactions FOR UPDATE USING (true);

-- Withdrawal Requests
CREATE POLICY "Allow public read access to withdrawal_requests" ON public.withdrawal_requests FOR SELECT USING (true);
CREATE POLICY "Allow public insert to withdrawal_requests" ON public.withdrawal_requests FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to withdrawal_requests" ON public.withdrawal_requests FOR UPDATE USING (true);

-- Bank Accounts
CREATE POLICY "Allow public read access to bank_accounts" ON public.bank_accounts FOR SELECT USING (true);
CREATE POLICY "Allow public insert to bank_accounts" ON public.bank_accounts FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to bank_accounts" ON public.bank_accounts FOR UPDATE USING (true);

-- Withdrawal History
CREATE POLICY "Allow public read access to withdrawal_history" ON public.withdrawal_history FOR SELECT USING (true);
CREATE POLICY "Allow public insert to withdrawal_history" ON public.withdrawal_history FOR INSERT WITH CHECK (true);

-- Topup Requests
CREATE POLICY "Allow public read access to topup_requests" ON public.topup_requests FOR SELECT USING (true);
CREATE POLICY "Allow public insert to topup_requests" ON public.topup_requests FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to topup_requests" ON public.topup_requests FOR UPDATE USING (true);

-- OTP Codes
CREATE POLICY "Allow public read access to otp_codes" ON public.otp_codes FOR SELECT USING (true);
CREATE POLICY "Allow public insert to otp_codes" ON public.otp_codes FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to otp_codes" ON public.otp_codes FOR UPDATE USING (true);
CREATE POLICY "Allow public delete to otp_codes" ON public.otp_codes FOR DELETE USING (true);

-- Push Notifications
CREATE POLICY "Allow public read access to push_notifications" ON public.push_notifications FOR SELECT USING (true);
CREATE POLICY "Allow public insert to push_notifications" ON public.push_notifications FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to push_notifications" ON public.push_notifications FOR UPDATE USING (true);

-- Platform Settings
CREATE POLICY "Allow public read access to platform_settings" ON public.platform_settings FOR SELECT USING (true);
CREATE POLICY "Allow public update to platform_settings" ON public.platform_settings FOR UPDATE USING (true);

-- Split Bills
CREATE POLICY "Allow public read access to split_bills" ON public.split_bills FOR SELECT USING (true);
CREATE POLICY "Allow public insert to split_bills" ON public.split_bills FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to split_bills" ON public.split_bills FOR UPDATE USING (true);

-- Split Bill Participants
CREATE POLICY "Allow public read access to split_bill_participants" ON public.split_bill_participants FOR SELECT USING (true);
CREATE POLICY "Allow public insert to split_bill_participants" ON public.split_bill_participants FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to split_bill_participants" ON public.split_bill_participants FOR UPDATE USING (true);

-- Notifications
CREATE POLICY "Allow public read access to notifications" ON public.notifications FOR SELECT USING (true);
CREATE POLICY "Allow public insert to notifications" ON public.notifications FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to notifications" ON public.notifications FOR UPDATE USING (true);

-- Merchant Transactions
CREATE POLICY "Allow public read access to merchant_transactions" ON public.merchant_transactions FOR SELECT USING (true);
CREATE POLICY "Allow public insert to merchant_transactions" ON public.merchant_transactions FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update to merchant_transactions" ON public.merchant_transactions FOR UPDATE USING (true);
```

### Secure Policies (Production)

Use these for production - they enforce proper access control:

```sql
-- ============================================================================
-- SECURE RLS POLICIES (FOR PRODUCTION)
-- First, drop all permissive policies, then create secure ones
-- ============================================================================

-- Drop permissive policies first (run this before creating secure policies)
/*
DROP POLICY IF EXISTS "Allow public read access to users" ON public.users;
DROP POLICY IF EXISTS "Allow public insert to users" ON public.users;
DROP POLICY IF EXISTS "Allow users to update own profile" ON public.users;
-- ... (drop all other permissive policies)
*/

-- ============================================================================
-- USERS TABLE - Secure Policies
-- ============================================================================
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
-- WALLETS TABLE - Secure Policies
-- ============================================================================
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
-- MERCHANTS TABLE - Secure Policies
-- ============================================================================
CREATE POLICY "merchants_select_policy" ON public.merchants
    FOR SELECT USING (
        user_id = get_current_user_id()    -- Own merchant profile
        OR is_admin()                       -- Admin can see all
        OR status = 'approved'              -- Public can see approved merchants for payments
    );

CREATE POLICY "merchants_insert_policy" ON public.merchants
    FOR INSERT WITH CHECK (
        user_id = get_current_user_id()    -- Creating own merchant profile
        OR get_current_user_id() IS NULL    -- During registration (anonymous)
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
-- BRANCHES TABLE - Secure Policies
-- ============================================================================
CREATE POLICY "branches_select_policy" ON public.branches
    FOR SELECT USING (
        merchant_id = get_current_merchant_id()  -- Own branches
        OR is_admin()                             -- Admin can see all
        OR is_active = true                       -- Public can see active branches for QR payments
    );

CREATE POLICY "branches_insert_policy" ON public.branches
    FOR INSERT WITH CHECK (
        merchant_id = get_current_merchant_id()  -- Creating own branch
        OR get_current_user_id() IS NULL          -- During registration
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
-- TRANSACTIONS TABLE - Secure Policies
-- ============================================================================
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
-- WITHDRAWAL_REQUESTS TABLE - Secure Policies
-- ============================================================================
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
-- BANK_ACCOUNTS TABLE - Secure Policies
-- ============================================================================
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
-- WITHDRAWAL_HISTORY TABLE - Secure Policies (Immutable Audit Trail)
-- ============================================================================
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
-- TOPUP_REQUESTS TABLE - Secure Policies
-- ============================================================================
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
-- PLATFORM_SETTINGS TABLE - Secure Policies
-- ============================================================================
CREATE POLICY "platform_settings_select_policy" ON public.platform_settings
    FOR SELECT USING (true);  -- Public read for app configuration

CREATE POLICY "platform_settings_insert_policy" ON public.platform_settings
    FOR INSERT WITH CHECK (is_admin());

CREATE POLICY "platform_settings_update_policy" ON public.platform_settings
    FOR UPDATE USING (is_admin());

CREATE POLICY "platform_settings_delete_policy" ON public.platform_settings
    FOR DELETE USING (is_admin());

-- ============================================================================
-- OTP_CODES TABLE - Secure Policies
-- ============================================================================
CREATE POLICY "otp_codes_select_policy" ON public.otp_codes
    FOR SELECT USING (true);  -- Allow checking OTPs

CREATE POLICY "otp_codes_insert_policy" ON public.otp_codes
    FOR INSERT WITH CHECK (true);  -- Allow creating OTPs

CREATE POLICY "otp_codes_update_policy" ON public.otp_codes
    FOR UPDATE USING (true);  -- Allow updating OTPs

CREATE POLICY "otp_codes_delete_policy" ON public.otp_codes
    FOR DELETE USING (true);  -- Allow deleting expired OTPs
```

---

## Platform Settings (Default Data)

```sql
INSERT INTO public.platform_settings (setting_key, setting_value, description)
VALUES 
    ('platform_commission_rate', '2.5', 'Default platform commission rate (%)'),
    ('referral_commission_rate', '0.5', 'Referral commission rate (%)'),
    ('min_topup_amount', '10', 'Minimum topup amount'),
    ('max_topup_amount', '10000', 'Maximum topup amount'),
    ('min_withdrawal_amount', '50', 'Minimum withdrawal amount'),
    ('withdrawal_fee', '1', 'Withdrawal processing fee')
ON CONFLICT (setting_key) DO NOTHING;
```

---

## Sample Test Data

```sql
-- =====================================================
-- TEST ACCOUNTS SUMMARY (PLAIN TEXT PASSWORDS)
-- =====================================================
-- 
-- ADMIN:
--   Mobile: 0123456789
--   Password: 123456
--   PIN: 123456
--   Balance: RM5,000
--
-- MEMBER 1 (Ahmad):
--   Mobile: 0111111111
--   Password: 111111
--   PIN: 111111
--   Balance: RM100
--
-- MEMBER 2 (Siti):
--   Mobile: 0122222222
--   Password: 222222
--   PIN: 222222
--   Balance: RM250
--
-- MEMBER 3 (Muthu):
--   Mobile: 0155555555
--   Password: 555555
--   PIN: 555555
--   Balance: RM75
--
-- MERCHANT 1 (Kedai Makan Ali):
--   Mobile: 0133333333
--   Password: 333333
--   PIN: 333333
--   Balance: RM1,500
--   Status: Approved
--
-- MERCHANT 2 (Mini Mart Aminah):
--   Mobile: 0144444444
--   Password: 444444
--   PIN: 444444
--   Balance: RM3,200
--   Status: Approved
--
-- MERCHANT 3 (Restoran Baru) - PENDING:
--   Mobile: 0166666666
--   Password: 666666
--   PIN: 666666
--   Balance: RM0
--   Status: Pending
-- =====================================================

-- Admin User
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'a0000000-0000-0000-0000-000000000001',
  '0123456789',
  'Admin User',
  'admin@nocap.com',
  'admin',
  'active',
  '123456',
  '123456',
  'ADMIN001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  5000.00,
  10000.00,
  5000.00
);

-- Member 1 (Ahmad)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'aa000000-0000-0000-0000-000000000001',
  '0111111111',
  'Ahmad Test Member',
  'ahmad@test.com',
  'member',
  'active',
  '111111',
  '111111',
  'AHMAD001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000001',
  100.00,
  500.00,
  400.00
);

-- Member 2 (Siti)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'aa000000-0000-0000-0000-000000000002',
  '0122222222',
  'Siti Test Member',
  'siti@test.com',
  'member',
  'active',
  '222222',
  '222222',
  'SITI0001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000003',
  'aa000000-0000-0000-0000-000000000002',
  250.00,
  300.00,
  50.00
);

-- Member 3 (Muthu)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'aa000000-0000-0000-0000-000000000003',
  '0155555555',
  'Muthu Test Member',
  'muthu@test.com',
  'member',
  'active',
  '555555',
  '555555',
  'MUTHU001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000006',
  'aa000000-0000-0000-0000-000000000003',
  75.00,
  100.00,
  25.00
);

-- Merchant 1 (Kedai Makan Ali)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'bb000000-0000-0000-0000-000000000001',
  '0133333333',
  'Kedai Makan Ali',
  'ali@kedaimakan.com',
  'merchant',
  'active',
  '333333',
  '333333',
  'KEDAI001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000004',
  'bb000000-0000-0000-0000-000000000001',
  1500.00,
  5000.00,
  3500.00
);

INSERT INTO public.merchants (id, user_id, business_name, manager_name, manager_mykad, business_mobile, company_registration_number, bank_name, bank_account_number, status, commission_rate, total_sales, available_balance)
VALUES (
  'ccc00000-0000-0000-0000-000000000001',
  'bb000000-0000-0000-0000-000000000001',
  'Kedai Makan Ali',
  'Ali bin Abu',
  '880101-01-1234',
  '0133333333',
  'SSM-123456-A',
  'Maybank',
  '1234567890',
  'approved',
  2.00,
  5000.00,
  1500.00
);

INSERT INTO public.branches (id, merchant_id, branch_name, address, qr_code, is_active)
VALUES 
  ('bbb00000-0000-0000-0000-000000000001', 'ccc00000-0000-0000-0000-000000000001', 'Kedai Makan Ali - Cawangan Utama', '123 Jalan Makan, Taman Sedap, 50000 Kuala Lumpur', 'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000001', true),
  ('bbb00000-0000-0000-0000-000000000002', 'ccc00000-0000-0000-0000-000000000001', 'Kedai Makan Ali - Cawangan PJ', '456 Jalan Enak, Petaling Jaya, 46000 Selangor', 'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000002', true);

-- Merchant 2 (Mini Mart Aminah)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'bb000000-0000-0000-0000-000000000002',
  '0144444444',
  'Mini Mart Aminah',
  'aminah@minimart.com',
  'merchant',
  'active',
  '444444',
  '444444',
  'MART0001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000005',
  'bb000000-0000-0000-0000-000000000002',
  3200.00,
  8000.00,
  4800.00
);

INSERT INTO public.merchants (id, user_id, business_name, manager_name, manager_mykad, business_mobile, company_registration_number, bank_name, bank_account_number, status, commission_rate, total_sales, available_balance)
VALUES (
  'ccc00000-0000-0000-0000-000000000002',
  'bb000000-0000-0000-0000-000000000002',
  'Mini Mart Aminah',
  'Aminah binti Hassan',
  '850505-05-5678',
  '0144444444',
  'SSM-789012-B',
  'CIMB',
  '9876543210',
  'approved',
  1.50,
  8000.00,
  3200.00
);

INSERT INTO public.branches (id, merchant_id, branch_name, address, qr_code, is_active)
VALUES (
  'bbb00000-0000-0000-0000-000000000003',
  'ccc00000-0000-0000-0000-000000000002',
  'Mini Mart Aminah - HQ',
  '789 Jalan Beli, Taman Jimat, 40000 Shah Alam',
  'NOCAP-MER-ccc00000-0000-0000-0000-000000000002-BR-bbb00000-0000-0000-0000-000000000003',
  true
);

-- Merchant 3 (Restoran Baru - Pending)
INSERT INTO public.users (id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code)
VALUES (
  'bb000000-0000-0000-0000-000000000003',
  '0166666666',
  'Restoran Baru',
  'baru@restoran.com',
  'merchant',
  'pending',
  '666666',
  '666666',
  'BARU0001'
);

INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000007',
  'bb000000-0000-0000-0000-000000000003',
  0.00,
  0.00,
  0.00
);

INSERT INTO public.merchants (id, user_id, business_name, manager_name, manager_mykad, business_mobile, company_registration_number, bank_name, bank_account_number, status, commission_rate)
VALUES (
  'ccc00000-0000-0000-0000-000000000003',
  'bb000000-0000-0000-0000-000000000003',
  'Restoran Baru',
  'Ahmad Baru',
  '900909-09-9012',
  '0166666666',
  'SSM-999888-C',
  'RHB',
  '5555666677',
  'pending',
  2.00
);

-- Bank Accounts
INSERT INTO public.bank_accounts (id, merchant_id, bank_name, account_number, account_holder_name, is_primary, is_verified, status)
VALUES 
  ('ba000000-0000-0000-0000-000000000001', 'ccc00000-0000-0000-0000-000000000001', 'Maybank', '1234567890', 'Ali bin Abu', true, true, 'active'),
  ('ba000000-0000-0000-0000-000000000002', 'ccc00000-0000-0000-0000-000000000002', 'CIMB', '9876543210', 'Aminah binti Hassan', true, true, 'active');
```

---

## Edge Functions

### 1. user-login

**File:** `supabase/functions/user-login/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import * as bcrypt from 'https://deno.land/x/bcrypt@v0.4.1/mod.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { mobile_number, password, role } = await req.json()

    if (!mobile_number || !password) {
      return new Response(
        JSON.stringify({ success: false, error: 'Mobile number and password are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    let query = supabase.from('users').select('*').eq('mobile_number', mobile_number)
    if (role) query = query.eq('role', role)

    const { data: users, error: userError } = await query.limit(1)

    if (userError || !users || users.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid mobile number or password' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const user = users[0]
    const storedHash = user.password_hash
    let isValid = false

    // Check if password is bcrypt hashed or plain text
    if (storedHash?.startsWith('$2')) {
      try { isValid = await bcrypt.compare(password, storedHash) } catch { isValid = false }
    } else {
      isValid = password === storedHash
    }

    if (!isValid) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid mobile number or password' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (user.status === 'suspended' || user.status === 'banned') {
      return new Response(
        JSON.stringify({ success: false, error: 'Your account has been suspended' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get wallet for members and admins
    let wallet = null
    if (user.role === 'member' || user.role === 'admin') {
      const { data: walletData } = await supabase.from('wallets').select('*').eq('user_id', user.id).single()
      wallet = walletData
    }

    // Get merchant data and branches for merchants
    let merchant = null, branches: any[] = []
    if (user.role === 'merchant') {
      const { data: merchantData } = await supabase.from('merchants').select('*').eq('user_id', user.id).single()
      merchant = merchantData
      if (merchant) {
        const { data: branchesData } = await supabase.from('branches').select('*').eq('merchant_id', merchant.id)
        branches = branchesData || []
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: user.id, mobile_number: user.mobile_number, full_name: user.full_name,
          email: user.email, role: user.role, status: user.status, pin_hash: user.pin_hash,
          referral_code: user.referral_code, created_at: user.created_at,
        },
        wallet, merchant, branches,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Login error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 2. reset-password

**File:** `supabase/functions/reset-password/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import * as bcrypt from 'https://deno.land/x/bcrypt@v0.4.1/mod.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function generateOTP(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

async function sendSMS(to: string, message: string): Promise<boolean> {
  const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const authToken = Deno.env.get('TWILIO_AUTH_TOKEN')
  const fromNumber = Deno.env.get('TWILIO_PHONE_NUMBER')

  if (!accountSid || !authToken || !fromNumber) {
    console.log('Twilio not configured - SMS not sent')
    return false
  }

  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          'Authorization': 'Basic ' + btoa(`${accountSid}:${authToken}`),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          To: to.startsWith('+') ? to : `+60${to.slice(1)}`,
          From: fromNumber,
          Body: message,
        }),
      }
    )
    return response.ok
  } catch (error) {
    console.error('SMS error:', error)
    return false
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { action, mobile_number, otp, new_password } = await req.json()
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // REQUEST OTP
    if (action === 'request_otp') {
      if (!mobile_number) {
        return new Response(JSON.stringify({ success: false, error: 'Mobile number required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      const { data: user } = await supabase.from('users').select('id').eq('mobile_number', mobile_number).single()
      if (!user) {
        return new Response(JSON.stringify({ success: false, error: 'No account found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      const otpCode = generateOTP()
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000)

      await supabase.from('otp_codes').delete().eq('mobile_number', mobile_number)
      await supabase.from('otp_codes').insert({ mobile_number, otp_code: otpCode, expires_at: expiresAt.toISOString(), attempts: 0 })

      const smsSent = await sendSMS(mobile_number, `Your NOCAP reset code: ${otpCode}. Valid for 10 minutes.`)

      return new Response(JSON.stringify({ 
        success: true, 
        message: smsSent ? 'OTP sent' : 'OTP generated (SMS not configured)',
        dev_otp: smsSent ? undefined : otpCode
      }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // VERIFY OTP
    if (action === 'verify_otp') {
      if (!mobile_number || !otp) {
        return new Response(JSON.stringify({ success: false, error: 'Mobile and OTP required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      const { data: otpRecord } = await supabase.from('otp_codes').select('*').eq('mobile_number', mobile_number).single()

      if (!otpRecord) {
        return new Response(JSON.stringify({ success: false, error: 'No OTP found' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      if (new Date(otpRecord.expires_at) < new Date()) {
        await supabase.from('otp_codes').delete().eq('mobile_number', mobile_number)
        return new Response(JSON.stringify({ success: false, error: 'OTP expired' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      if (otpRecord.attempts >= 3) {
        await supabase.from('otp_codes').delete().eq('mobile_number', mobile_number)
        return new Response(JSON.stringify({ success: false, error: 'Too many attempts' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      if (otpRecord.otp_code !== otp) {
        await supabase.from('otp_codes').update({ attempts: otpRecord.attempts + 1 }).eq('mobile_number', mobile_number)
        return new Response(JSON.stringify({ success: false, error: 'Invalid OTP' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      await supabase.from('otp_codes').update({ verified: true }).eq('mobile_number', mobile_number)
      return new Response(JSON.stringify({ success: true, message: 'OTP verified' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // RESET PASSWORD
    if (action === 'reset_password') {
      if (!mobile_number || !new_password) {
        return new Response(JSON.stringify({ success: false, error: 'Mobile and password required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      const { data: otpRecord } = await supabase.from('otp_codes').select('*').eq('mobile_number', mobile_number).eq('verified', true).single()

      if (!otpRecord) {
        return new Response(JSON.stringify({ success: false, error: 'Please verify OTP first' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      const passwordHash = await bcrypt.hash(new_password)
      await supabase.from('users').update({ password_hash: passwordHash }).eq('mobile_number', mobile_number)
      await supabase.from('otp_codes').delete().eq('mobile_number', mobile_number)

      return new Response(JSON.stringify({ success: true, message: 'Password reset successfully' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({ success: false, error: 'Invalid action' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (error) {
    console.error('Error:', error)
    return new Response(JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
```

### 3. wallet-transfer

**File:** `supabase/functions/wallet-transfer/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { sender_id, recipient_mobile, amount, description } = await req.json()

    if (!sender_id || !recipient_mobile || !amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Amount must be positive' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // Get sender wallet
    const { data: senderWallet, error: senderError } = await supabase
      .from('wallets').select('*').eq('user_id', sender_id).single()

    if (senderError || !senderWallet) {
      return new Response(
        JSON.stringify({ success: false, error: 'Sender wallet not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (senderWallet.balance < amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Insufficient balance' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Find recipient by mobile
    const { data: recipient } = await supabase
      .from('users').select('id, full_name').eq('mobile_number', recipient_mobile).single()

    if (!recipient) {
      return new Response(
        JSON.stringify({ success: false, error: 'Recipient not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get recipient wallet
    const { data: recipientWallet } = await supabase
      .from('wallets').select('*').eq('user_id', recipient.id).single()

    if (!recipientWallet) {
      return new Response(
        JSON.stringify({ success: false, error: 'Recipient wallet not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Perform transfer
    const newSenderBalance = Number(senderWallet.balance) - Number(amount)
    const newRecipientBalance = Number(recipientWallet.balance) + Number(amount)

    await supabase.from('wallets').update({ balance: newSenderBalance }).eq('id', senderWallet.id)
    await supabase.from('wallets').update({ balance: newRecipientBalance }).eq('id', recipientWallet.id)

    // Create transaction records
    const refNumber = `TRF${Date.now()}`
    
    await supabase.from('transactions').insert([
      {
        user_id: sender_id,
        amount: amount,
        transaction_type: 'transfer',
        status: 'completed',
        reference_number: refNumber,
        description: description || `Transfer to ${recipient_mobile}`,
        metadata: { recipient_id: recipient.id, recipient_name: recipient.full_name }
      },
      {
        user_id: recipient.id,
        amount: amount,
        transaction_type: 'transfer',
        status: 'completed',
        reference_number: `${refNumber}R`,
        description: description || `Received from transfer`,
        metadata: { sender_id: sender_id }
      }
    ])

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Transfer successful',
        reference_number: refNumber,
        new_balance: newSenderBalance
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Transfer error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 4. qr-payment

**File:** `supabase/functions/qr-payment/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { payer_id, merchant_id, branch_id, amount, description } = await req.json()

    if (!payer_id || !merchant_id || !amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // Get payer wallet
    const { data: payerWallet } = await supabase
      .from('wallets').select('*').eq('user_id', payer_id).single()

    if (!payerWallet || payerWallet.balance < amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Insufficient balance' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get merchant
    const { data: merchant } = await supabase
      .from('merchants').select('*').eq('id', merchant_id).single()

    if (!merchant) {
      return new Response(
        JSON.stringify({ success: false, error: 'Merchant not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Calculate commission
    const commissionRate = Number(merchant.commission_rate || 2.5) / 100
    const platformCommission = Number(amount) * commissionRate
    const merchantAmount = Number(amount) - platformCommission

    // Update payer wallet
    const newPayerBalance = Number(payerWallet.balance) - Number(amount)
    await supabase.from('wallets').update({ 
      balance: newPayerBalance,
      total_spent: Number(payerWallet.total_spent || 0) + Number(amount)
    }).eq('id', payerWallet.id)

    // Update merchant balance
    const newMerchantBalance = Number(merchant.available_balance || 0) + merchantAmount
    const newTotalSales = Number(merchant.total_sales || 0) + Number(amount)
    await supabase.from('merchants').update({ 
      available_balance: newMerchantBalance,
      total_sales: newTotalSales
    }).eq('id', merchant_id)

    // Create transaction record
    const refNumber = `QRP${Date.now()}`

    await supabase.from('transactions').insert({
      user_id: payer_id,
      merchant_id: merchant_id,
      branch_id: branch_id,
      amount: amount,
      platform_commission: platformCommission,
      merchant_amount: merchantAmount,
      transaction_type: 'payment',
      status: 'completed',
      reference_number: refNumber,
      description: description || `Payment to ${merchant.business_name}`,
    })

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Payment successful',
        reference_number: refNumber,
        amount_paid: amount,
        new_balance: newPayerBalance,
        merchant_name: merchant.business_name
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Payment error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 5. split-bill

**File:** `supabase/functions/split-bill/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function generateShareCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let code = ''
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { action, ...params } = await req.json()
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // CREATE SPLIT BILL
    if (action === 'create-split-bill') {
      const { creatorId, merchantId, branchId, totalAmount, numberOfPeople, description } = params

      if (!creatorId || !totalAmount || !numberOfPeople) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing required fields' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const shareCode = generateShareCode()
      const amountPerPerson = Math.ceil((totalAmount / numberOfPeople) * 100) / 100

      const { data: splitBill, error } = await supabase
        .from('split_bills')
        .insert({
          creator_id: creatorId,
          merchant_id: merchantId,
          branch_id: branchId,
          total_amount: totalAmount,
          amount_per_person: amountPerPerson,
          number_of_people: numberOfPeople,
          share_code: shareCode,
          description,
          status: 'pending',
        })
        .select()
        .single()

      if (error) throw error

      // Add creator as first participant
      await supabase.from('split_bill_participants').insert({
        split_bill_id: splitBill.id,
        user_id: creatorId,
        amount: amountPerPerson,
        status: 'pending',
        is_creator: true,
      })

      return new Response(
        JSON.stringify({ success: true, splitBill, shareCode }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // GET SPLIT BILL BY CODE
    if (action === 'get-split-bill') {
      const { shareCode, splitBillId } = params

      let query = supabase.from('split_bills').select(`
        *,
        creator:users!creator_id(id, full_name, mobile_number),
        merchant:merchants(id, business_name),
        branch:branches(id, branch_name),
        participants:split_bill_participants(
          id, user_id, amount, status, paid_at,
          user:users(id, full_name, mobile_number)
        )
      `)

      if (shareCode) {
        query = query.eq('share_code', shareCode)
      } else if (splitBillId) {
        query = query.eq('id', splitBillId)
      } else {
        return new Response(
          JSON.stringify({ success: false, error: 'Share code or ID required' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { data: splitBill, error } = await query.single()

      if (error || !splitBill) {
        return new Response(
          JSON.stringify({ success: false, error: 'Split bill not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({ success: true, splitBill }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // JOIN SPLIT BILL
    if (action === 'join-split-bill') {
      const { userId, shareCode } = params

      const { data: splitBill } = await supabase
        .from('split_bills')
        .select('*')
        .eq('share_code', shareCode)
        .single()

      if (!splitBill) {
        return new Response(
          JSON.stringify({ success: false, error: 'Split bill not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Check if already joined
      const { data: existing } = await supabase
        .from('split_bill_participants')
        .select('id')
        .eq('split_bill_id', splitBill.id)
        .eq('user_id', userId)
        .single()

      if (existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'Already joined this split bill' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Check if full
      const { count } = await supabase
        .from('split_bill_participants')
        .select('id', { count: 'exact' })
        .eq('split_bill_id', splitBill.id)

      if (count && count >= splitBill.number_of_people) {
        return new Response(
          JSON.stringify({ success: false, error: 'Split bill is full' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      await supabase.from('split_bill_participants').insert({
        split_bill_id: splitBill.id,
        user_id: userId,
        amount: splitBill.amount_per_person,
        status: 'pending',
      })

      return new Response(
        JSON.stringify({ success: true, message: 'Joined split bill' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // PAY SPLIT BILL SHARE
    if (action === 'pay-split-bill') {
      const { userId, splitBillId } = params

      // Get user's wallet
      const { data: wallet } = await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', userId)
        .single()

      // Get participant record
      const { data: participant } = await supabase
        .from('split_bill_participants')
        .select('*, split_bill:split_bills(*)')
        .eq('split_bill_id', splitBillId)
        .eq('user_id', userId)
        .single()

      if (!participant || !wallet) {
        return new Response(
          JSON.stringify({ success: false, error: 'Not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      if (wallet.balance < participant.amount) {
        return new Response(
          JSON.stringify({ success: false, error: 'Insufficient balance' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Deduct from wallet
      const newBalance = Number(wallet.balance) - Number(participant.amount)
      await supabase.from('wallets').update({ balance: newBalance }).eq('id', wallet.id)

      // Update participant status
      await supabase
        .from('split_bill_participants')
        .update({ status: 'paid', paid_at: new Date().toISOString() })
        .eq('id', participant.id)

      // Create transaction
      await supabase.from('transactions').insert({
        user_id: userId,
        amount: participant.amount,
        transaction_type: 'payment',
        status: 'completed',
        description: `Split bill payment`,
        reference_number: `SPL${Date.now()}`,
      })

      // Check if all paid
      const { data: allParticipants } = await supabase
        .from('split_bill_participants')
        .select('status')
        .eq('split_bill_id', splitBillId)

      const allPaid = allParticipants?.every(p => p.status === 'paid')
      if (allPaid) {
        await supabase
          .from('split_bills')
          .update({ status: 'completed' })
          .eq('id', splitBillId)
      }

      return new Response(
        JSON.stringify({ success: true, message: 'Payment successful', new_balance: newBalance }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // GET MY SPLIT BILLS
    if (action === 'get-my-split-bills') {
      const { userId } = params

      const { data: participations } = await supabase
        .from('split_bill_participants')
        .select(`
          *,
          split_bill:split_bills(
            *,
            creator:users!creator_id(full_name),
            merchant:merchants(business_name)
          )
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })

      return new Response(
        JSON.stringify({ success: true, splitBills: participations || [] }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Invalid action' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Split bill error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 6. send-push-notification

**File:** `supabase/functions/send-push-notification/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { user_id, title, body, data } = await req.json()

    if (!user_id || !title || !body) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const expoToken = Deno.env.get('EXPO_ACCESS_TOKEN')

    // Get user's push token
    const { data: user } = await supabase
      .from('users').select('push_token').eq('id', user_id).single()

    if (!user?.push_token) {
      return new Response(
        JSON.stringify({ success: false, error: 'User has no push token' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Send via Expo
    const message = {
      to: user.push_token,
      sound: 'default',
      title,
      body,
      data: data || {},
    }

    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        ...(expoToken ? { 'Authorization': `Bearer ${expoToken}` } : {}),
      },
      body: JSON.stringify(message),
    })

    const result = await response.json()

    // Store notification record
    await supabase.from('push_notifications').insert({
      user_id,
      title,
      body,
      data,
      notification_type: data?.type || 'general',
      is_sent: response.ok,
      sent_at: response.ok ? new Date().toISOString() : null,
    })

    return new Response(
      JSON.stringify({ success: response.ok, result }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Push notification error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 7. process-withdrawal

**File:** `supabase/functions/process-withdrawal/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { merchant_id, amount, bank_name, bank_account } = await req.json()

    if (!merchant_id || !amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // Get merchant
    const { data: merchant } = await supabase
      .from('merchants').select('*').eq('id', merchant_id).single()

    if (!merchant) {
      return new Response(
        JSON.stringify({ success: false, error: 'Merchant not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if ((merchant.available_balance || 0) < amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Insufficient balance' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Calculate fee
    const fee = 1.00 // RM1 withdrawal fee
    const netAmount = Number(amount) - fee

    // Create withdrawal request
    const refNumber = `WDR${Date.now()}`
    const newBalance = Number(merchant.available_balance) - Number(amount)

    await supabase.from('merchants').update({ available_balance: newBalance }).eq('id', merchant_id)

    const { data: withdrawal } = await supabase.from('withdrawal_requests').insert({
      merchant_id,
      amount,
      fee,
      net_amount: netAmount,
      bank_name: bank_name || merchant.bank_name,
      bank_account_number: bank_account || merchant.bank_account_number,
      account_name: merchant.business_account_name || merchant.manager_name,
      reference_number: refNumber,
      status: 'pending',
    }).select().single()

    // Create transaction record
    await supabase.from('transactions').insert({
      user_id: merchant.user_id,
      merchant_id: merchant_id,
      amount: amount,
      platform_commission: fee,
      transaction_type: 'withdrawal',
      status: 'pending',
      reference_number: refNumber,
      description: `Withdrawal to ${bank_name || merchant.bank_name}`,
    })

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Withdrawal request submitted',
        reference_number: refNumber,
        new_balance: newBalance,
        withdrawal_id: withdrawal?.id
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Withdrawal error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 8. raudhahpay-topup

**File:** `supabase/functions/raudhahpay-topup/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { action, user_id, amount, callback_url } = await req.json()
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    const apiKey = Deno.env.get('RAUDHAHPAY_API_KEY')
    const secretKey = Deno.env.get('RAUDHAHPAY_SECRET_KEY')
    const merchantId = Deno.env.get('RAUDHAHPAY_MERCHANT_ID')

    // CREATE PAYMENT
    if (action === 'create_payment') {
      if (!user_id || !amount) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing required fields' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { data: user } = await supabase.from('users').select('*').eq('id', user_id).single()
      if (!user) {
        return new Response(
          JSON.stringify({ success: false, error: 'User not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const refNumber = `TOP${Date.now()}`

      // Store pending topup
      await supabase.from('topup_requests').insert({
        user_id,
        amount,
        payment_reference: refNumber,
        status: 'pending',
      })

      // If RaudhahPay not configured, return mock response
      if (!apiKey || !secretKey || !merchantId) {
        return new Response(
          JSON.stringify({ 
            success: true, 
            payment_url: `https://example.com/pay?ref=${refNumber}`,
            reference_number: refNumber,
            message: 'RaudhahPay not configured - mock payment URL'
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // TODO: Implement actual RaudhahPay API integration here
      
      return new Response(
        JSON.stringify({ success: true, reference_number: refNumber }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // WEBHOOK CALLBACK
    if (action === 'webhook') {
      const { reference_number, status, transaction_id } = await req.json()

      const { data: topup } = await supabase
        .from('topup_requests').select('*').eq('payment_reference', reference_number).single()

      if (!topup) {
        return new Response(
          JSON.stringify({ success: false, error: 'Topup not found' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      if (status === 'success') {
        // Get wallet and update balance
        const { data: wallet } = await supabase
          .from('wallets').select('*').eq('user_id', topup.user_id).single()

        if (wallet) {
          const newBalance = Number(wallet.balance) + Number(topup.amount)
          await supabase.from('wallets').update({ 
            balance: newBalance,
            total_earned: Number(wallet.total_earned || 0) + Number(topup.amount)
          }).eq('id', wallet.id)

          await supabase.from('transactions').insert({
            user_id: topup.user_id,
            amount: topup.amount,
            transaction_type: 'topup',
            status: 'completed',
            reference_number,
            description: 'Wallet top-up via RaudhahPay',
          })
        }

        await supabase.from('topup_requests').update({ 
          status: 'completed',
          provider_response: { transaction_id }
        }).eq('id', topup.id)
      } else {
        await supabase.from('topup_requests').update({ status: 'failed' }).eq('id', topup.id)
      }

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Invalid action' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Topup error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 9. merchant-register

**File:** `supabase/functions/merchant-register/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import * as bcrypt from 'https://deno.land/x/bcrypt@v0.4.1/mod.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function generateReferralCode(name: string): string {
  const prefix = name.substring(0, 1).toUpperCase()
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let code = prefix
  for (let i = 0; i < 7; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const {
      mobileNumber,
      password,
      managerName,
      managerMykad,
      businessName,
      businessMobile,
      companyName,
      companyRegNumber,
      businessAccountName,
      bankName,
      bankAccountNumber,
    } = await req.json()

    // Validate required fields
    if (!mobileNumber || !password || !managerName || !businessName) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    // Check if mobile number already exists
    const { data: existingUser } = await supabase
      .from('users')
      .select('id, role')
      .eq('mobile_number', mobileNumber)
      .single()

    if (existingUser) {
      // Check if they already have a merchant profile
      const { data: existingMerchant } = await supabase
        .from('merchants')
        .select('id')
        .eq('user_id', existingUser.id)
        .single()

      if (existingMerchant) {
        return new Response(
          JSON.stringify({ success: false, error: 'This mobile number is already registered as a merchant' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({ success: false, error: 'This mobile number is already registered' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password)
    const referralCode = generateReferralCode(managerName)

    // Create user
    const { data: newUser, error: userError } = await supabase
      .from('users')
      .insert({
        mobile_number: mobileNumber,
        full_name: managerName,
        mykad_number: managerMykad,
        password_hash: passwordHash,
        role: 'merchant',
        status: 'pending',
        referral_code: referralCode,
        bank_name: bankName,
        bank_account_number: bankAccountNumber,
      })
      .select()
      .single()

    if (userError) {
      console.error('User creation error:', userError)
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to create user account' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create merchant profile
    const { data: merchant, error: merchantError } = await supabase
      .from('merchants')
      .insert({
        user_id: newUser.id,
        business_name: businessName,
        manager_name: managerName,
        manager_mykad: managerMykad,
        business_mobile: businessMobile || mobileNumber,
        company_name: companyName,
        company_registration_number: companyRegNumber,
        business_account_name: businessAccountName,
        bank_name: bankName,
        bank_account_number: bankAccountNumber,
        status: 'pending',
        commission_rate: 2.50,
        total_sales: 0,
        available_balance: 0,
      })
      .select()
      .single()

    if (merchantError) {
      console.error('Merchant creation error:', merchantError)
      // Cleanup: delete the user if merchant creation fails
      await supabase.from('users').delete().eq('id', newUser.id)
      return new Response(
        JSON.stringify({ success: false, error: 'Failed to create merchant profile' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create wallet
    await supabase.from('wallets').insert({
      user_id: newUser.id,
      balance: 0,
      total_earned: 0,
      total_spent: 0,
    })

    // Create default branch
    await supabase.from('branches').insert({
      merchant_id: merchant.id,
      branch_name: 'Main Branch',
      address: '',
      is_active: true,
    })

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Merchant registration successful',
        user: {
          id: newUser.id,
          mobile_number: newUser.mobile_number,
          full_name: newUser.full_name,
          role: newUser.role,
          status: newUser.status,
          referral_code: newUser.referral_code,
        },
        merchant: {
          id: merchant.id,
          business_name: merchant.business_name,
          status: merchant.status,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Merchant registration error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

### 10. merchant-approval-sms

**File:** `supabase/functions/merchant-approval-sms/index.ts`

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function sendSMS(to: string, message: string): Promise<boolean> {
  const accountSid = Deno.env.get('TWILIO_ACCOUNT_SID')
  const authToken = Deno.env.get('TWILIO_AUTH_TOKEN')
  const fromNumber = Deno.env.get('TWILIO_PHONE_NUMBER')

  if (!accountSid || !authToken || !fromNumber) {
    console.log('Twilio not configured - SMS not sent')
    return false
  }

  try {
    // Format Malaysian number
    let formattedNumber = to
    if (to.startsWith('0')) {
      formattedNumber = `+60${to.slice(1)}`
    } else if (!to.startsWith('+')) {
      formattedNumber = `+${to}`
    }

    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          'Authorization': 'Basic ' + btoa(`${accountSid}:${authToken}`),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          To: formattedNumber,
          From: fromNumber,
          Body: message,
        }),
      }
    )

    const result = await response.json()
    console.log('SMS result:', result)
    return response.ok
  } catch (error) {
    console.error('SMS error:', error)
    return false
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { merchantId, action, reason } = await req.json()

    if (!merchantId || !action) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing required fields' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    // Get merchant and user details
    const { data: merchant, error: merchantError } = await supabase
      .from('merchants')
      .select('*, users!inner(mobile_number, full_name)')
      .eq('id', merchantId)
      .single()

    if (merchantError || !merchant) {
      return new Response(
        JSON.stringify({ success: false, error: 'Merchant not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const mobileNumber = merchant.users.mobile_number
    const businessName = merchant.business_name

    let message = ''
    if (action === 'approved') {
      message = `NOCAP: Congratulations! Your merchant application for "${businessName}" has been approved. You can now log in and start accepting payments. Thank you for joining NOCAP!`
    } else if (action === 'rejected') {
      message = `NOCAP: We regret to inform you that your merchant application for "${businessName}" has been rejected.${reason ? ` Reason: ${reason}` : ''} Please contact support for more information.`
    } else {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid action' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const smsSent = await sendSMS(mobileNumber, message)

    return new Response(
      JSON.stringify({
        success: true,
        smsSent,
        message: smsSent ? 'SMS notification sent' : 'SMS not sent (Twilio not configured)',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Merchant approval SMS error:', error)
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

---

## Environment Variables / Secrets

Set these secrets in your Supabase project:

```bash
# Required (auto-set by Supabase)
# SUPABASE_URL
# SUPABASE_SERVICE_ROLE_KEY

# For SMS (Twilio) - required for password reset and merchant approval notifications
supabase secrets set TWILIO_ACCOUNT_SID=your_account_sid
supabase secrets set TWILIO_AUTH_TOKEN=your_auth_token
supabase secrets set TWILIO_PHONE_NUMBER=+1234567890

# For Push Notifications (Expo)
supabase secrets set EXPO_ACCESS_TOKEN=your_expo_token

# For Payment Processing (RaudhahPay)
supabase secrets set RAUDHAHPAY_API_KEY=your_api_key
supabase secrets set RAUDHAHPAY_SECRET_KEY=your_secret_key
supabase secrets set RAUDHAHPAY_MERCHANT_ID=your_merchant_id
```

---

## Migration Checklist

### Pre-Migration
- [ ] Export all data from FamousDB
- [ ] Create new Supabase project
- [ ] Note down Supabase URL and API keys

### Database Setup
- [ ] Run extensions (uuid-ossp)
- [ ] Create all tables (in order due to foreign keys)
- [ ] Create all indexes
- [ ] Create all functions
- [ ] Create all triggers
- [ ] Enable RLS on all tables
- [ ] Create RLS policies (permissive for dev, secure for prod)
- [ ] Insert platform settings

### Edge Functions
- [ ] Create all edge function directories
- [ ] Deploy user-login
- [ ] Deploy reset-password
- [ ] Deploy wallet-transfer
- [ ] Deploy qr-payment
- [ ] Deploy split-bill
- [ ] Deploy send-push-notification
- [ ] Deploy process-withdrawal
- [ ] Deploy raudhahpay-topup
- [ ] Deploy merchant-register
- [ ] Deploy merchant-approval-sms

### Secrets Configuration
- [ ] Set TWILIO_ACCOUNT_SID
- [ ] Set TWILIO_AUTH_TOKEN
- [ ] Set TWILIO_PHONE_NUMBER
- [ ] Set EXPO_ACCESS_TOKEN (if using push notifications)
- [ ] Set RAUDHAHPAY_* secrets (if using RaudhahPay)

### Data Migration
- [ ] Import users data
- [ ] Import wallets data
- [ ] Import merchants data
- [ ] Import branches data
- [ ] Import transactions data
- [ ] Import other tables as needed

### Application Update
- [ ] Update SUPABASE_URL in app/lib/supabase.ts
- [ ] Update SUPABASE_ANON_KEY in app/lib/supabase.ts
- [ ] Update SUPABASE_SERVICE_ROLE_KEY in app/lib/supabase.ts
- [ ] Test all login flows
- [ ] Test all transactions
- [ ] Test merchant registration
- [ ] Test admin functions

### Post-Migration
- [ ] Verify all data integrity
- [ ] Test all edge functions
- [ ] Monitor for errors
- [ ] Enable secure RLS policies for production
- [ ] Set up database backups
- [ ] Document any issues and resolutions

---

## Quick Reference

### Test Accounts

| Role | Mobile | Password | PIN |
|------|--------|----------|-----|
| Admin | 0123456789 | 123456 | 123456 |
| Member | 0111111111 | 111111 | 111111 |
| Member | 0122222222 | 222222 | 222222 |
| Merchant | 0133333333 | 333333 | 333333 |
| Merchant | 0144444444 | 444444 | 444444 |
| Merchant (Pending) | 0166666666 | 666666 | 666666 |

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/user-login` | POST | User authentication |
| `/functions/v1/reset-password` | POST | Password reset (OTP) |
| `/functions/v1/wallet-transfer` | POST | P2P transfer |
| `/functions/v1/qr-payment` | POST | QR code payment |
| `/functions/v1/split-bill` | POST | Bill splitting |
| `/functions/v1/send-push-notification` | POST | Push notification |
| `/functions/v1/process-withdrawal` | POST | Merchant withdrawal |
| `/functions/v1/raudhahpay-topup` | POST | Wallet topup |
| `/functions/v1/merchant-register` | POST | Merchant registration |
| `/functions/v1/merchant-approval-sms` | POST | Approval SMS notification |

---

**Document Version:** 1.0  
**Generated:** February 3, 2026
