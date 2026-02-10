# NOCAP E-Wallet Deployment Guide

> **Custom Domain**: For deploying to **nocap.life**, see [CUSTOM_DOMAIN_SETUP.md](./CUSTOM_DOMAIN_SETUP.md) for DNS, SSL, and hosting configuration. For VPS-specific deployment, see [VPS_DEPLOYMENT_GUIDE.md](./VPS_DEPLOYMENT_GUIDE.md). For Docker-based deployment, see [DOCKER_DEPLOYMENT_GUIDE.md](./DOCKER_DEPLOYMENT_GUIDE.md). For a quick reference, see [QUICK_DEPLOY.md](./QUICK_DEPLOY.md).




This comprehensive guide covers deploying the NOCAP E-Wallet application with Supabase backend, including all edge functions, database setup, and troubleshooting.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Supabase Project Setup](#supabase-project-setup)
3. [Update API Keys in Code](#update-api-keys-in-code)
4. [Database Schema Setup](#database-schema-setup)
5. [Edge Functions Deployment](#edge-functions-deployment)
6. [Environment Variables](#environment-variables)
7. [Testing](#testing)
8. [Troubleshooting](#troubleshooting)

---

## Prerequisites

- Node.js 18+ installed
- Supabase CLI installed
- A Supabase account (https://supabase.com)
- Git installed

### Install Supabase CLI

```bash
# Using npm
npm install -g supabase

# Or using Homebrew (macOS)
brew install supabase/tap/supabase

# Verify installation
supabase --version
```

---

## Supabase Project Setup

### 1. Create a Supabase Project

1. Go to https://supabase.com/dashboard
2. Click "New Project"
3. Fill in project details:
   - Name: `nocap-ewallet`
   - Database Password: (save this securely)
   - Region: Choose closest to your users
4. Wait for project to be created (2-3 minutes)

### 2. Get Your API Keys

1. Go to your project dashboard
2. Click **Settings** (gear icon) → **API**
3. Copy these values:

```
Project URL: https://[your-project-ref].supabase.co
anon/public key: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
service_role key: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

**IMPORTANT:** The keys should start with `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9` - they are JWT tokens.

---

## Update API Keys in Code

### Update `app/lib/supabase.ts`

Open `app/lib/supabase.ts` and replace the placeholder values with your actual Supabase credentials:

```typescript
// Line 11 - Replace with your project URL
const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';

// Line 16 - Replace with your anon key (from Dashboard > Settings > API)
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.YOUR_ACTUAL_ANON_KEY_HERE';

// Line 21 - Replace with your service role key (from Dashboard > Settings > API)
const SUPABASE_SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.YOUR_ACTUAL_SERVICE_ROLE_KEY_HERE';
```

⚠️ **Security Notes:**
- The `anon` key is safe for client-side code (has RLS protection)
- The `service_role` key bypasses RLS - use with caution
- For production, only use service role key server-side

---

## Database Schema Setup

### 1. Run Schema SQL

1. Go to Supabase Dashboard → **SQL Editor**
2. Click **New Query**
3. Copy and paste the contents of `database/schema.sql`
4. Click **Run**

### 2. Run Sample Data (for testing)

1. In SQL Editor, click **New Query**
2. Copy contents of `database/sample-data.sql`
3. Click **Run**

This creates test accounts:

| Role | Mobile | Password | PIN |
|------|--------|----------|-----|
| Admin | 0123456789 | 123456 | 123456 |
| Member | 0111111111 | 111111 | 111111 |
| Member | 0122222222 | 222222 | 222222 |
| Merchant | 0133333333 | 333333 | 333333 |

### 3. Add OTP Table (for password reset)

Run this SQL to create the OTP codes table:

```sql
-- OTP codes table for password reset
CREATE TABLE IF NOT EXISTS public.otp_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mobile_number VARCHAR(15) NOT NULL,
    otp_code VARCHAR(6) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER DEFAULT 0,
    verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for faster lookups
CREATE INDEX IF NOT EXISTS idx_otp_codes_mobile ON public.otp_codes(mobile_number);

-- Auto-delete expired OTPs (optional - run as a cron job)
-- DELETE FROM public.otp_codes WHERE expires_at < NOW();
```

---

## Edge Functions Deployment

### Overview of Edge Functions

| Function | Purpose | Required Secrets |
|----------|---------|------------------|
| `user-login` | User authentication | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` |
| `reset-password` | Password reset via SMS OTP | + `TWILIO_*` |
| `send-push-notification` | Push notifications | + `EXPO_ACCESS_TOKEN` |
| `raudhahpay-topup` | Payment processing | + `RAUDHAHPAY_*` |
| `qr-payment` | QR code payments | Base secrets only |
| `process-withdrawal` | Merchant withdrawals | Base secrets only |
| `wallet-transfer` | P2P transfers | Base secrets only |
| `split-bill` | Bill splitting | Base secrets only |

### Step 1: Login to Supabase CLI

```bash
supabase login
```

This opens a browser for authentication.

### Step 2: Link Your Project

```bash
# Get your project ref from the dashboard URL or Settings > General
supabase link --project-ref YOUR_PROJECT_REF
```

Example: If your URL is `https://jsfustiqdtasmhnerpkl.supabase.co`, your project ref is `jsfustiqdtasmhnerpkl`.

### Step 3: Create Edge Functions Directory

```bash
mkdir -p supabase/functions
```

### Step 4: Create user-login Function

```bash
mkdir -p supabase/functions/user-login
```

Create file `supabase/functions/user-login/index.ts`:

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

    let wallet = null
    if (user.role === 'member' || user.role === 'admin') {
      const { data: walletData } = await supabase.from('wallets').select('*').eq('user_id', user.id).single()
      wallet = walletData
    }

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

### Step 5: Create reset-password Function

```bash
mkdir -p supabase/functions/reset-password
```

Create file `supabase/functions/reset-password/index.ts`:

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
        dev_otp: smsSent ? undefined : otpCode // Only show in dev when SMS not configured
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

### Step 6: Create wallet-transfer Function

```bash
mkdir -p supabase/functions/wallet-transfer
```

Create file `supabase/functions/wallet-transfer/index.ts`:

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
      .from('users').select('id').eq('mobile_number', recipient_mobile).single()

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
    const newSenderBalance = senderWallet.balance - amount
    const newRecipientBalance = recipientWallet.balance + amount

    await supabase.from('wallets').update({ balance: newSenderBalance }).eq('id', senderWallet.id)
    await supabase.from('wallets').update({ balance: newRecipientBalance }).eq('id', recipientWallet.id)

    // Create transaction records
    const refNumber = `TRF${Date.now()}`
    
    await supabase.from('transactions').insert([
      {
        wallet_id: senderWallet.id,
        type: 'transfer_out',
        amount: -amount,
        balance_after: newSenderBalance,
        reference_number: refNumber,
        description: description || `Transfer to ${recipient_mobile}`,
        status: 'completed',
      },
      {
        wallet_id: recipientWallet.id,
        type: 'transfer_in',
        amount: amount,
        balance_after: newRecipientBalance,
        reference_number: refNumber,
        description: description || `Transfer from sender`,
        status: 'completed',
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

### Step 7: Create qr-payment Function

```bash
mkdir -p supabase/functions/qr-payment
```
### Step 12: Create split-bill Function

```bash
mkdir -p supabase/functions/split-bill
```

Create file `supabase/functions/split-bill/index.ts`:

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
      const newBalance = wallet.balance - participant.amount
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


Create file `supabase/functions/qr-payment/index.ts`:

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
      .from('merchants').select('*, users(*)').eq('id', merchant_id).single()

    if (!merchant) {
      return new Response(
        JSON.stringify({ success: false, error: 'Merchant not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Calculate commission (e.g., 2%)
    const commissionRate = 0.02
    const commission = amount * commissionRate
    const merchantAmount = amount - commission

    // Update payer wallet
    const newPayerBalance = payerWallet.balance - amount
    await supabase.from('wallets').update({ balance: newPayerBalance }).eq('id', payerWallet.id)

    // Update merchant balance
    const newMerchantBalance = (merchant.wallet_balance || 0) + merchantAmount
    await supabase.from('merchants').update({ wallet_balance: newMerchantBalance }).eq('id', merchant_id)

    // Create transaction records
    const refNumber = `QRP${Date.now()}`

    await supabase.from('transactions').insert({
      wallet_id: payerWallet.id,
      type: 'payment',
      amount: -amount,
      balance_after: newPayerBalance,
      reference_number: refNumber,
      description: description || `Payment to ${merchant.business_name}`,
      merchant_id: merchant_id,
      branch_id: branch_id,
      status: 'completed',
    })

    await supabase.from('merchant_transactions').insert({
      merchant_id: merchant_id,
      branch_id: branch_id,
      type: 'sale',
      amount: merchantAmount,
      commission: commission,
      reference_number: refNumber,
      payer_id: payer_id,
      status: 'completed',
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

### Step 8: Create send-push-notification Function

```bash
mkdir -p supabase/functions/send-push-notification
```

Create file `supabase/functions/send-push-notification/index.ts`:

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
    await supabase.from('notifications').insert({
      user_id,
      title,
      body,
      data,
      status: response.ok ? 'sent' : 'failed',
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

### Step 9: Create process-withdrawal Function

```bash
mkdir -p supabase/functions/process-withdrawal
```

Create file `supabase/functions/process-withdrawal/index.ts`:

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

    if ((merchant.wallet_balance || 0) < amount) {
      return new Response(
        JSON.stringify({ success: false, error: 'Insufficient balance' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create withdrawal request
    const refNumber = `WDR${Date.now()}`
    const newBalance = merchant.wallet_balance - amount

    await supabase.from('merchants').update({ wallet_balance: newBalance }).eq('id', merchant_id)

    await supabase.from('withdrawal_requests').insert({
      merchant_id,
      amount,
      bank_name: bank_name || merchant.bank_name,
      bank_account_number: bank_account || merchant.bank_account_number,
      reference_number: refNumber,
      status: 'pending',
    })

    await supabase.from('merchant_transactions').insert({
      merchant_id,
      type: 'withdrawal',
      amount: -amount,
      reference_number: refNumber,
      status: 'pending',
    })

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Withdrawal request submitted',
        reference_number: refNumber,
        new_balance: newBalance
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

### Step 10: Create raudhahpay-topup Function

```bash
mkdir -p supabase/functions/raudhahpay-topup
```

Create file `supabase/functions/raudhahpay-topup/index.ts`:

```typescript
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { createHmac } from 'https://deno.land/std@0.168.0/node/crypto.ts'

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
        reference_number: refNumber,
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

      // Create RaudhahPay payment (actual implementation)
      // ... RaudhahPay API integration code here ...

      return new Response(
        JSON.stringify({ success: true, reference_number: refNumber }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // WEBHOOK CALLBACK
    if (action === 'webhook') {
      const { reference_number, status, transaction_id } = await req.json()

      const { data: topup } = await supabase
        .from('topup_requests').select('*').eq('reference_number', reference_number).single()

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
          const newBalance = wallet.balance + topup.amount
          await supabase.from('wallets').update({ balance: newBalance }).eq('id', wallet.id)

          await supabase.from('transactions').insert({
            wallet_id: wallet.id,
            type: 'topup',
            amount: topup.amount,
            balance_after: newBalance,
            reference_number,
            description: 'Wallet top-up via RaudhahPay',
            status: 'completed',
          })
        }

        await supabase.from('topup_requests').update({ status: 'completed', transaction_id }).eq('id', topup.id)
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

### Step 11: Deploy All Functions

```bash
# Deploy each function
supabase functions deploy user-login
supabase functions deploy reset-password
supabase functions deploy wallet-transfer
supabase functions deploy qr-payment
supabase functions deploy send-push-notification
supabase functions deploy process-withdrawal
supabase functions deploy raudhahpay-topup

# Or deploy all at once
supabase functions deploy
```

---

## Environment Variables

### Set Secrets via CLI

```bash
# Required for all functions (automatically set by Supabase)
# SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are auto-injected

# For SMS (Twilio) - required for password reset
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

### View Current Secrets

```bash
supabase secrets list
```

---

## Testing

### Test Login Function

```bash
curl -X POST 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/user-login' \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_ANON_KEY' \
  -d '{"mobile_number": "0111111111", "password": "111111"}'
```

### Test in App

1. Start the app: `npm start`
2. Go to login screen
3. Use test account: Mobile `0111111111`, Password `111111`
4. Check console for login logs

### View Function Logs

```bash
supabase functions logs user-login --tail
```

---

## Troubleshooting

### "Failed to fetch" Error

**Causes:**
1. Edge function not deployed
2. Invalid API keys
3. Network issues

**Solutions:**
1. Deploy functions: `supabase functions deploy`
2. Check API keys in `app/lib/supabase.ts`
3. Test with curl to verify function is working

### "Invalid API key" Error

1. Go to Supabase Dashboard → Settings → API
2. Copy the `anon` key (starts with `eyJ...`)
3. Update `SUPABASE_ANON_KEY` in `app/lib/supabase.ts`

### Function Returns 500 Error

```bash
# Check logs
supabase functions logs user-login

# Common issues:
# - Missing environment variables
# - Database connection issues
# - Code errors
```

### Direct Database Fallback

If edge functions aren't working, the app will fall back to direct database login. This requires:

1. Valid `SUPABASE_SERVICE_ROLE_KEY` in `app/lib/supabase.ts`
2. Plain text passwords in database (for testing)
3. Sample data loaded via `database/sample-data.sql`

---

## Production Checklist

- [ ] Replace placeholder API keys with real ones
- [ ] Deploy all edge functions
- [ ] Set all environment secrets
- [ ] Run database schema
- [ ] Apply RLS policies (`database/secure-rls-policies.sql`)
- [ ] Configure Twilio for SMS
- [ ] Configure Expo for push notifications
- [ ] Configure RaudhahPay for payments
- [ ] Test all login flows
- [ ] Test password reset
- [ ] Enable database backups
- [ ] Set up monitoring

---

## Quick Reference

### CLI Commands

```bash
supabase login                    # Login to Supabase
supabase link --project-ref XXX   # Link project
supabase functions deploy         # Deploy all functions
supabase functions deploy NAME    # Deploy specific function
supabase functions logs NAME      # View function logs
supabase secrets set KEY=VALUE    # Set environment variable
supabase secrets list             # List all secrets
supabase db push                  # Push database changes
```

### Test Accounts

| Role | Mobile | Password |
|------|--------|----------|
| Admin | 0123456789 | 123456 |
| Member | 0111111111 | 111111 |
| Merchant | 0133333333 | 333333 |

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/user-login` | POST | User authentication |
| `/functions/v1/reset-password` | POST | Password reset |
| `/functions/v1/wallet-transfer` | POST | P2P transfer |
| `/functions/v1/qr-payment` | POST | QR payment |
| `/functions/v1/raudhahpay-topup` | POST | Wallet topup |
| `/functions/v1/process-withdrawal` | POST | Merchant withdrawal |
| `/functions/v1/send-push-notification` | POST | Push notification |
