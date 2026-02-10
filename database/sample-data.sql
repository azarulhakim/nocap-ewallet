-- =====================================================
-- SAMPLE TEST DATA FOR E-WALLET APPLICATION
-- Run this in Supabase SQL Editor after schema.sql
-- =====================================================

-- First, add password_hash column if it doesn't exist
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);

-- Clean up any existing test data (use text pattern matching)
DELETE FROM public.withdrawal_history WHERE withdrawal_id IN (SELECT id FROM public.withdrawal_requests WHERE reference_number LIKE 'WDR-2026%');
DELETE FROM public.topup_requests WHERE user_id IN (SELECT id FROM public.users WHERE mobile_number IN ('0123456789', '0111111111', '0122222222', '0133333333', '0144444444', '0155555555', '0166666666'));
DELETE FROM public.transactions WHERE reference_number LIKE '%-2026%';
DELETE FROM public.withdrawal_requests WHERE reference_number LIKE 'WDR-2026%';
DELETE FROM public.bank_accounts WHERE merchant_id IN (SELECT id FROM public.merchants WHERE business_name IN ('Kedai Makan Ali', 'Mini Mart Aminah', 'Restoran Baru'));
DELETE FROM public.branches WHERE merchant_id IN (SELECT id FROM public.merchants WHERE business_name IN ('Kedai Makan Ali', 'Mini Mart Aminah', 'Restoran Baru'));
DELETE FROM public.merchants WHERE business_name IN ('Kedai Makan Ali', 'Mini Mart Aminah', 'Restoran Baru');
DELETE FROM public.wallets WHERE user_id IN (SELECT id FROM public.users WHERE mobile_number IN ('0123456789', '0111111111', '0122222222', '0133333333', '0144444444', '0155555555', '0166666666'));
DELETE FROM public.users WHERE mobile_number IN ('0123456789', '0111111111', '0122222222', '0133333333', '0144444444', '0155555555', '0166666666');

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
--   Branches: 2
--
-- =====================================================

-- =====================================================
-- 1. CREATE ADMIN USER
-- Mobile: 0123456789 | Password: 123456 | PIN: 123456
-- =====================================================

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

-- Admin wallet with RM5000 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000001',
  'a0000000-0000-0000-0000-000000000001',
  5000.00,
  10000.00,
  5000.00
);

-- =====================================================
-- 2. CREATE FIRST TEST MEMBER
-- Mobile: 0111111111 | Password: 111111 | PIN: 111111
-- =====================================================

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

-- Member wallet with RM100 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000001',
  100.00,
  500.00,
  400.00
);



-- =====================================================
-- 3. CREATE SECOND TEST MEMBER (for transfer testing)
-- Mobile: 0122222222 | Password: 222222 | PIN: 222222
-- =====================================================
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

-- Second member wallet with RM250 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000003',
  'aa000000-0000-0000-0000-000000000002',
  250.00,
  300.00,
  50.00
);

-- =====================================================
-- 4. CREATE THIRD TEST MEMBER (for split bill testing)
-- Mobile: 0155555555 | Password: 555555 | PIN: 555555
-- =====================================================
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

-- Third member wallet with RM75 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000006',
  'aa000000-0000-0000-0000-000000000003',
  75.00,
  100.00,
  25.00
);

-- =====================================================
-- 5. CREATE TEST MERCHANT WITH APPROVED STATUS
-- Mobile: 0133333333 | Password: 333333 | PIN: 333333
-- =====================================================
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

-- Merchant wallet with RM1500 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000004',
  'bb000000-0000-0000-0000-000000000001',
  1500.00,
  5000.00,
  3500.00
);

-- Merchant profile (approved)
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

-- =====================================================
-- 6. CREATE MERCHANT BRANCHES
-- =====================================================
INSERT INTO public.branches (id, merchant_id, branch_name, address, qr_code, is_active)
VALUES (
  'bbb00000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  'Kedai Makan Ali - Cawangan Utama',
  '123 Jalan Makan, Taman Sedap, 50000 Kuala Lumpur',
  'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000001',
  true
);

INSERT INTO public.branches (id, merchant_id, branch_name, address, qr_code, is_active)
VALUES (
  'bbb00000-0000-0000-0000-000000000002',
  'ccc00000-0000-0000-0000-000000000001',
  'Kedai Makan Ali - Cawangan PJ',
  '456 Jalan Enak, Petaling Jaya, 46000 Selangor',
  'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000002',
  true
);

-- =====================================================
-- 7. CREATE SECOND MERCHANT
-- Mobile: 0144444444 | Password: 444444 | PIN: 444444
-- =====================================================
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

-- Second merchant wallet with RM3200 balance
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000005',
  'bb000000-0000-0000-0000-000000000002',
  3200.00,
  8000.00,
  4800.00
);

-- Second merchant profile (approved)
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

-- Branch for second merchant
INSERT INTO public.branches (id, merchant_id, branch_name, address, qr_code, is_active)
VALUES (
  'bbb00000-0000-0000-0000-000000000003',
  'ccc00000-0000-0000-0000-000000000002',
  'Mini Mart Aminah - HQ',
  '789 Jalan Beli, Taman Jimat, 40000 Shah Alam',
  'NOCAP-MER-ccc00000-0000-0000-0000-000000000002-BR-bbb00000-0000-0000-0000-000000000003',
  true
);

-- =====================================================
-- 8. CREATE PENDING MERCHANT (for admin approval testing)
-- Mobile: 0166666666 | Password: 666666 | PIN: 666666
-- =====================================================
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

-- Pending merchant wallet
INSERT INTO public.wallets (id, user_id, balance, total_earned, total_spent)
VALUES (
  'e0000000-0000-0000-0000-000000000007',
  'bb000000-0000-0000-0000-000000000003',
  0.00,
  0.00,
  0.00
);

-- Pending merchant profile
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

-- =====================================================
-- 9. SAMPLE TRANSACTIONS
-- Note: Using user_id as the main reference (schema doesn't have sender_id/receiver_id)
-- =====================================================

-- Transaction 1: Ahmad topped up RM50
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000001',
  'aa000000-0000-0000-0000-000000000001',
  50.00,
  'topup',
  'completed',
  'TOP-20260128-001',
  'Top up via FPX - Maybank'
);

-- Transaction 2: Ahmad paid at Kedai Makan Ali RM25
INSERT INTO public.transactions (id, user_id, merchant_id, branch_id, amount, platform_commission, merchant_amount, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  'bbb00000-0000-0000-0000-000000000001',
  25.00,
  0.50,
  24.50,
  'payment',
  'completed',
  'PAY-20260128-001',
  'Payment at Kedai Makan Ali - Cawangan Utama'
);

-- Transaction 3: Ahmad transferred RM15 to Siti
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description, metadata)
VALUES (
  'd0000000-0000-0000-0000-000000000003',
  'aa000000-0000-0000-0000-000000000001',
  15.00,
  'transfer',
  'completed',
  'TRF-20260128-001',
  'Transfer to Siti Test Member',
  '{"recipient_id": "aa000000-0000-0000-0000-000000000002", "recipient_name": "Siti Test Member"}'::jsonb
);

-- Transaction 4: Siti received transfer from Ahmad
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description, metadata)
VALUES (
  'd0000000-0000-0000-0000-000000000004',
  'aa000000-0000-0000-0000-000000000002',
  15.00,
  'transfer',
  'completed',
  'TRF-20260128-001R',
  'Received from Ahmad Test Member',
  '{"sender_id": "aa000000-0000-0000-0000-000000000001", "sender_name": "Ahmad Test Member"}'::jsonb
);

-- Transaction 5: Siti topped up RM100
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000005',
  'aa000000-0000-0000-0000-000000000002',
  100.00,
  'topup',
  'completed',
  'TOP-20260128-002',
  'Top up via FPX - CIMB'
);

-- Transaction 6: Siti paid at Mini Mart Aminah RM35.50
INSERT INTO public.transactions (id, user_id, merchant_id, branch_id, amount, platform_commission, merchant_amount, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000006',
  'aa000000-0000-0000-0000-000000000002',
  'ccc00000-0000-0000-0000-000000000002',
  'bbb00000-0000-0000-0000-000000000003',
  35.50,
  0.53,
  34.97,
  'payment',
  'completed',
  'PAY-20260128-002',
  'Payment at Mini Mart Aminah - HQ'
);

-- Transaction 7: Kedai Makan Ali withdrawal
INSERT INTO public.transactions (id, user_id, merchant_id, amount, platform_commission, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000007',
  'bb000000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  500.00,
  5.00,
  'withdrawal',
  'completed',
  'WDR-20260128-001',
  'Withdrawal to Maybank ****1234'
);

-- Transaction 8: Ahmad received referral commission
INSERT INTO public.transactions (id, user_id, amount, referral_commission, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000008',
  'aa000000-0000-0000-0000-000000000001',
  5.00,
  5.00,
  'commission',
  'completed',
  'REF-20260128-001',
  'Referral bonus - Siti joined using your code'
);

-- Transaction 9: Ahmad topped up another RM200 (yesterday)
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description, created_at)
VALUES (
  'd0000000-0000-0000-0000-000000000009',
  'aa000000-0000-0000-0000-000000000001',
  200.00,
  'topup',
  'completed',
  'TOP-20260127-001',
  'Top up via FPX - Maybank',
  NOW() - INTERVAL '1 day'
);

-- Transaction 10: Ahmad paid at Kedai Makan Ali RM18.90 (yesterday)
INSERT INTO public.transactions (id, user_id, merchant_id, branch_id, amount, platform_commission, merchant_amount, transaction_type, status, reference_number, description, created_at)
VALUES (
  'd0000000-0000-0000-0000-000000000010',
  'aa000000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  'bbb00000-0000-0000-0000-000000000002',
  18.90,
  0.38,
  18.52,
  'payment',
  'completed',
  'PAY-20260127-001',
  'Payment at Kedai Makan Ali - Cawangan PJ',
  NOW() - INTERVAL '1 day'
);

-- Transaction 11: Muthu topped up RM50
INSERT INTO public.transactions (id, user_id, amount, transaction_type, status, reference_number, description)
VALUES (
  'd0000000-0000-0000-0000-000000000011',
  'aa000000-0000-0000-0000-000000000003',
  50.00,
  'topup',
  'completed',
  'TOP-20260128-003',
  'Top up via FPX - RHB'
);

-- =====================================================
-- 10. SAMPLE WITHDRAWAL REQUESTS (for admin testing)
-- =====================================================
INSERT INTO public.withdrawal_requests (id, merchant_id, amount, fee, net_amount, bank_name, bank_account_number, account_name, status, reference_number, completed_at)
VALUES (
  'eee00000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  500.00,
  5.00,
  495.00,
  'Maybank',
  '1234567890',
  'Ali bin Abu',
  'completed',
  'WDR-20260128-001',
  NOW()
);

-- Pending withdrawal request
INSERT INTO public.withdrawal_requests (id, merchant_id, amount, fee, net_amount, bank_name, bank_account_number, account_name, status, reference_number)
VALUES (
  'eee00000-0000-0000-0000-000000000002',
  'ccc00000-0000-0000-0000-000000000002',
  1000.00,
  10.00,
  990.00,
  'CIMB',
  '9876543210',
  'Aminah binti Hassan',
  'pending',
  'WDR-20260128-002'
);

-- =====================================================
-- 11. SAMPLE BANK ACCOUNTS (for merchants)
-- Note: Schema uses merchant_id, not user_id; is_primary, not is_default
-- =====================================================
INSERT INTO public.bank_accounts (id, merchant_id, bank_name, account_number, account_holder_name, is_primary, is_verified, status)
VALUES (
  'ba000000-0000-0000-0000-000000000001',
  'ccc00000-0000-0000-0000-000000000001',
  'Maybank',
  '1234567890',
  'Ali bin Abu',
  true,
  true,
  'active'
);

INSERT INTO public.bank_accounts (id, merchant_id, bank_name, account_number, account_holder_name, is_primary, is_verified, status)
VALUES (
  'ba000000-0000-0000-0000-000000000002',
  'ccc00000-0000-0000-0000-000000000002',
  'CIMB',
  '9876543210',
  'Aminah binti Hassan',
  true,
  true,
  'active'
);

-- =====================================================
-- 12. SAMPLE TOPUP REQUESTS
-- =====================================================
INSERT INTO public.topup_requests (id, user_id, amount, payment_method, payment_reference, status)
VALUES (
  'ddd00000-0000-0000-0000-000000000001',
  'aa000000-0000-0000-0000-000000000001',
  50.00,
  'FPX',
  'FPX-20260128-001',
  'completed'
);

INSERT INTO public.topup_requests (id, user_id, amount, payment_method, payment_reference, status)
VALUES (
  'ddd00000-0000-0000-0000-000000000002',
  'aa000000-0000-0000-0000-000000000002',
  100.00,
  'FPX',
  'FPX-20260128-002',
  'completed'
);

-- =====================================================
-- 13. SAMPLE WITHDRAWAL HISTORY (audit trail)
-- =====================================================
INSERT INTO public.withdrawal_history (id, withdrawal_id, previous_status, new_status, changed_by, notes)
VALUES (
  'fff00000-0000-0000-0000-000000000001',
  'eee00000-0000-0000-0000-000000000001',
  'pending',
  'processing',
  'a0000000-0000-0000-0000-000000000001',
  'Processing withdrawal request'
);

INSERT INTO public.withdrawal_history (id, withdrawal_id, previous_status, new_status, changed_by, notes)
VALUES (
  'fff00000-0000-0000-0000-000000000002',
  'eee00000-0000-0000-0000-000000000001',
  'processing',
  'completed',
  'a0000000-0000-0000-0000-000000000001',
  'Withdrawal completed successfully'
);

-- =====================================================
-- VERIFICATION QUERIES (Run these to verify data)
-- =====================================================
SELECT 'Users' as table_name, COUNT(*) as count FROM public.users
UNION ALL
SELECT 'Wallets', COUNT(*) FROM public.wallets
UNION ALL
SELECT 'Merchants', COUNT(*) FROM public.merchants
UNION ALL
SELECT 'Branches', COUNT(*) FROM public.branches
UNION ALL
SELECT 'Transactions', COUNT(*) FROM public.transactions
UNION ALL
SELECT 'Withdrawal Requests', COUNT(*) FROM public.withdrawal_requests
UNION ALL
SELECT 'Bank Accounts', COUNT(*) FROM public.bank_accounts
UNION ALL
SELECT 'Topup Requests', COUNT(*) FROM public.topup_requests
UNION ALL
SELECT 'Withdrawal History', COUNT(*) FROM public.withdrawal_history
UNION ALL
SELECT 'Platform Settings', COUNT(*) FROM public.platform_settings;

-- =====================================================
-- TEST ACCOUNTS SUMMARY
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
--   Branches: 2
--
-- MERCHANT 2 (Mini Mart Aminah):
--   Mobile: 0144444444
--   Password: 444444
--   PIN: 444444
--   Balance: RM3,200
--   Status: Approved
--   Branches: 1
--
-- MERCHANT 3 (Restoran Baru) - PENDING:
--   Mobile: 0166666666
--   Password: 666666
--   PIN: 666666
--   Balance: RM0
--   Status: Pending (for admin approval testing)
--
-- =====================================================
