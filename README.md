# Nocap E-Wallet

A comprehensive mobile e-wallet application built with React Native (Expo) and Supabase backend.

**Live Domain:** [https://nocap.life](https://nocap.life)


## Features

### For Members
- Digital wallet with balance management
- QR code payments to merchants
- Peer-to-peer transfers
- Split bill functionality
- Transaction history
- Referral system
- Push notifications

### For Merchants
- Accept QR code payments
- Multi-branch management
- Transaction tracking
- Withdrawal to bank account
- Sales analytics

### For Admins
- User management
- Merchant approvals
- Transaction monitoring
- Withdrawal processing
- System reports

## Tech Stack

- **Frontend:** React Native with Expo
- **Backend:** Supabase (PostgreSQL + Edge Functions)
- **Authentication:** Custom PIN-based authentication
- **Payments:** RaudhahPay integration
- **Notifications:** Expo Push Notifications

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn
- Expo CLI (`npm install -g expo-cli`)
- Supabase account

### Installation

1. Clone the repository:
   ```bash
   git clone https://github.com/your-repo/nocap-ewallet.git
   cd nocap-ewallet
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure Supabase:
   - Update `app/lib/supabase.ts` with your Supabase credentials
   - Run the database schema from `database/schema.sql`
   - Deploy edge functions (see `DEPLOYMENT_GUIDE.md`)

4. Start the development server:
   ```bash
   npx expo start
   ```

### Running on Different Platforms

```bash
# iOS Simulator
npx expo start --ios

# Android Emulator
npx expo start --android

# Web Browser
npx expo start --web
```

## Project Structure

```
├── app/
│   ├── _layout.tsx          # Root layout
│   ├── index.tsx            # Landing page
│   ├── auth/                # Authentication screens
│   │   ├── login.tsx
│   │   ├── register.tsx
│   │   ├── merchant-register.tsx
│   │   ├── forgot-password.tsx
│   │   └── pin-setup.tsx
│   ├── member/              # Member screens
│   │   ├── index.tsx        # Dashboard
│   │   ├── wallet.tsx
│   │   ├── transfer.tsx
│   │   ├── topup.tsx
│   │   ├── scan.tsx
│   │   ├── split-bill.tsx
│   │   ├── profile.tsx
│   │   └── ...
│   ├── merchant/            # Merchant screens
│   │   ├── index.tsx        # Dashboard
│   │   ├── transactions.tsx
│   │   ├── withdraw.tsx
│   │   ├── branches.tsx
│   │   └── ...
│   ├── admin/               # Admin screens
│   │   ├── index.tsx        # Dashboard
│   │   ├── merchants.tsx
│   │   ├── withdrawals.tsx
│   │   └── ...
│   ├── components/          # Reusable components
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   ├── Header.tsx
│   │   ├── Input.tsx
│   │   ├── QRScanner.tsx
│   │   ├── QRCodeGenerator.tsx
│   │   └── ...
│   └── lib/                 # Utilities and services
│       ├── supabase.ts
│       ├── store.ts
│       ├── constants.ts
│       └── ...
├── database/
│   ├── schema.sql           # Database schema
│   ├── sample-data.sql      # Test data
│   └── secure-rls-policies.sql
├── docker/                  # Docker deployment files
│   ├── nginx/
│   │   ├── nginx.conf       # Main Nginx configuration
│   │   └── default.conf     # Server block configuration
│   └── scripts/
│       ├── docker-entrypoint.sh    # Container startup script
│       └── init-letsencrypt.sh     # SSL initialization
├── public/
│   └── .well-known/         # Deep linking files
│       ├── apple-app-site-association
│       └── assetlinks.json
├── Dockerfile               # Multi-stage Docker build
├── docker-compose.yml       # Docker Compose (dev/staging)
├── docker-compose.prod.yml  # Docker Compose (production)
├── .dockerignore            # Docker build exclusions
├── DEPLOYMENT_GUIDE.md      # Full deployment guide (Supabase)
├── CUSTOM_DOMAIN_SETUP.md   # Domain setup for nocap.life
├── VPS_DEPLOYMENT_GUIDE.md  # Step-by-step VPS deployment
├── DOCKER_DEPLOYMENT_GUIDE.md # Docker-based deployment
├── QUICK_DEPLOY.md          # Quick deploy reference
└── README.md

```

## Deployment

### Web Deployment (nocap.life)

1. Build the web version:
   ```bash
   npm run build
   ```

2. Upload the `dist` folder to your web hosting

3. Follow the deployment guide for your hosting type:
   - **Docker (Recommended):** [Docker Deployment Guide](DOCKER_DEPLOYMENT_GUIDE.md)
   - **VPS (DigitalOcean, Vultr, Hetzner, etc.):** [VPS Deployment Guide](VPS_DEPLOYMENT_GUIDE.md)
   - **General/Shared Hosting:** [Custom Domain Setup Guide](CUSTOM_DOMAIN_SETUP.md)
   - **Quick Reference:** [Quick Deploy](QUICK_DEPLOY.md)

### Docker Deployment (Recommended)

```bash
# Clone and deploy with Docker
git clone https://github.com/your-repo/nocap-ewallet.git
cd nocap-ewallet
docker compose up -d --build

# Initialize SSL
chmod +x docker/scripts/init-letsencrypt.sh
./docker/scripts/init-letsencrypt.sh
```

See [DOCKER_DEPLOYMENT_GUIDE.md](DOCKER_DEPLOYMENT_GUIDE.md) for the complete Docker deployment walkthrough.


### Mobile Deployment

1. Build for iOS:
   ```bash
   eas build --platform ios
   ```

2. Build for Android:
   ```bash
   eas build --platform android
   ```

See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for complete Supabase backend instructions.


## Configuration

### Environment Variables

Update `app/lib/supabase.ts`:
```typescript
const SUPABASE_URL = 'https://your-project.supabase.co';
const SUPABASE_ANON_KEY = 'your-anon-key';
const SUPABASE_SERVICE_ROLE_KEY = 'your-service-role-key';
```

### Custom Domain

The app is configured for **nocap.life**. Key files:
- `app.json` - Bundle IDs and deep linking
- `app/lib/constants.ts` - Domain configuration
- `public/.well-known/` - iOS/Android verification files

## Test Accounts

| Role | Mobile | Password | PIN |
|------|--------|----------|-----|
| Admin | 0123456789 | 123456 | 123456 |
| Member | 0111111111 | 111111 | 111111 |
| Member | 0122222222 | 222222 | 222222 |
| Merchant | 0133333333 | 333333 | 333333 |

## API Documentation

### Edge Functions

| Function | Description |
|----------|-------------|
| `user-login` | User authentication |
| `reset-password` | Password reset via OTP |
| `wallet-transfer` | P2P transfers |
| `qr-payment` | QR code payments |
| `raudhahpay-topup` | Wallet top-up |
| `process-withdrawal` | Merchant withdrawals |
| `split-bill` | Bill splitting |
| `send-push-notification` | Push notifications |

## Support

- **Email:** support@nocap.life
- **Website:** https://nocap.life/support
- **Documentation:** See `/docs` folder


## License

Copyright © 2024 Nocap. All rights reserved.

---

## Quick Commands

```bash
# Start development
npm start

# Build for web
npx expo export --platform web

# Build for iOS
eas build --platform ios

# Build for Android
eas build --platform android

# Deploy edge functions
supabase functions deploy

# View logs
supabase functions logs user-login --tail
```
