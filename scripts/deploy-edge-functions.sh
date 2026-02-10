#!/bin/bash

# =============================================================================
# NOCAP E-Wallet Edge Functions Deployment Script
# =============================================================================
# This script helps deploy all edge functions to Supabase
# 
# Prerequisites:
# 1. Supabase CLI installed: npm install -g supabase
# 2. Logged in: supabase login
# 3. Project linked: supabase link --project-ref YOUR_PROJECT_REF
#
# Usage:
#   chmod +x scripts/deploy-edge-functions.sh
#   ./scripts/deploy-edge-functions.sh
# =============================================================================

set -e

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║     NOCAP E-Wallet Edge Functions Deployment                   ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# Check if supabase CLI is installed
if ! command -v supabase &> /dev/null; then
    echo "❌ Supabase CLI not found. Please install it first:"
    echo "   npm install -g supabase"
    exit 1
fi

echo "✓ Supabase CLI found"

# Check if logged in
if ! supabase projects list &> /dev/null; then
    echo "❌ Not logged in to Supabase. Please run:"
    echo "   supabase login"
    exit 1
fi

echo "✓ Logged in to Supabase"

# Create functions directory if it doesn't exist
mkdir -p supabase/functions

# List of functions to deploy
FUNCTIONS=(
    "user-login"
    "reset-password"
    "wallet-transfer"
    "qr-payment"
    "send-push-notification"
    "process-withdrawal"
    "raudhahpay-topup"
    "split-bill"
)

echo ""
echo "📦 Functions to deploy:"
for func in "${FUNCTIONS[@]}"; do
    echo "   - $func"
done
echo ""

# Deploy each function
echo "🚀 Starting deployment..."
echo ""

for func in "${FUNCTIONS[@]}"; do
    echo "Deploying $func..."
    if [ -d "supabase/functions/$func" ]; then
        supabase functions deploy "$func" --no-verify-jwt
        echo "✓ $func deployed successfully"
    else
        echo "⚠ $func directory not found - skipping"
        echo "  Create it with: mkdir -p supabase/functions/$func"
    fi
    echo ""
done

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║                    Deployment Complete!                        ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
echo "📝 Next steps:"
echo "1. Set environment variables (secrets):"
echo "   supabase secrets set TWILIO_ACCOUNT_SID=your_sid"
echo "   supabase secrets set TWILIO_AUTH_TOKEN=your_token"
echo "   supabase secrets set TWILIO_PHONE_NUMBER=+1234567890"
echo "   supabase secrets set EXPO_ACCESS_TOKEN=your_token"
echo "   supabase secrets set RAUDHAHPAY_API_KEY=your_key"
echo "   supabase secrets set RAUDHAHPAY_SECRET_KEY=your_secret"
echo "   supabase secrets set RAUDHAHPAY_MERCHANT_ID=your_id"
echo ""
echo "2. View function logs:"
echo "   supabase functions logs user-login --tail"
echo ""
echo "3. Test functions:"
echo "   curl -X POST 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/user-login' \\"
echo "     -H 'Content-Type: application/json' \\"
echo "     -H 'Authorization: Bearer YOUR_ANON_KEY' \\"
echo "     -d '{\"mobile_number\": \"0111111111\", \"password\": \"111111\"}'"
echo ""
