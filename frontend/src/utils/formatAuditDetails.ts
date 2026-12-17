/**
 * Converts both historical technical audit log strings and empty action entries
 * into clean, natural-language sentences suitable for non-technical admins.
 */

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  staff: 'Staff',
  trainer: 'Trainer',
  member: 'Member',
  registered_user: 'Registered User',
  user: 'User',
}

const HUMAN_LABELS: Record<string, string> = {
  philsys: 'PhilSys National ID',
  drivers_license: "Driver's License",
  school_id: 'School ID',
  umid: 'UMID',
  passport: 'Passport',
  postal_id: 'Postal ID',
  voters_id: "Voter's ID",
  other_gov_id: 'Government ID',
  duplicate_email: 'email address',
  duplicate_id: 'government ID',
  duplicate_face: 'facial profile',
  scheduled_at: 'schedule',
  duration_minutes: 'duration',
  notes: 'member notes',
  coach_notes: 'coach notes',
  rejection_reason: 'rejection reason',
  trainer_id: 'assigned coach',
  member_id: 'assigned member',
  package_id: 'package',
}

const ACTION_FALLBACK_DETAILS: Record<string, string> = {
  AUTH_LOGIN_STEP1_CHALLENGE:
    'Verified email and password; awaiting facial recognition verification to complete sign-in.',
  AUTH_GOOGLE_STEP1_CHALLENGE:
    'Verified Google account sign-in; awaiting facial recognition verification to complete sign-in.',
  AUTH_LOGIN_SUCCESS: 'Signed in to the account using email and password.',
  AUTH_GOOGLE_LOGIN_SUCCESS: 'Signed in to the account using Google Sign-In.',
  AUTH_FACE_VERIFY_SUCCESS: 'Verified identity via facial recognition during sign-in.',
  PASSWORD_RESET_REQUESTED: 'Issued a password reset link for this account.',
  PASSWORD_RESET_COMPLETED:
    'Completed password reset and signed out previous active sessions.',
  ACCOUNT_PROFILE_UPDATED: 'Updated account profile details.',
  ACCOUNT_PASSWORD_CHANGED:
    'Changed the account password and signed out previous active sessions.',
  MEMBER_UPDATED: 'Updated member profile details.',
  CHURN_MODEL_RETRAINED:
    'Retrained the member retention prediction model and refreshed churn risk scores.',
}

function formatRoleLabel(rawRole: string): string {
  const key = rawRole.trim().toLowerCase()
  return (
    ROLE_LABELS[key] ??
    key
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  )
}

function formatHumanToken(rawToken: string): string {
  const key = rawToken.trim().toLowerCase()
  return (
    HUMAN_LABELS[key] ??
    key.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  )
}

function formatPhpAmount(rawAmount: string): string {
  const numeric = Number(rawAmount.replace(/,/g, '').trim())
  if (!Number.isFinite(numeric)) return `₱${rawAmount.trim()}`
  const isWhole = Math.abs(numeric - Math.round(numeric)) < 0.005
  return `₱${numeric.toLocaleString('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  })}`
}

function formatActionFallback(action?: string): string {
  if (!action) return 'Recorded an administrative or account activity event.'
  const mapped = ACTION_FALLBACK_DETAILS[action]
  if (mapped) return mapped
  const normalized = action
    .replace(/[._-]+/g, ' ')
    .trim()
    .toLowerCase()
  return `Recorded activity for ${normalized}.`
}

interface LegacyRule {
  pattern: RegExp
  format: (match: RegExpMatchArray) => string
}

const LEGACY_REWRITE_RULES: LegacyRule[] = [
  {
    pattern: /^Updated user '([^']+)' \(role=([^,]+), is_active=(True|False)\)\.?$/i,
    format: ([, email, role, isActive]) => {
      const status = isActive.toLowerCase() === 'true' ? 'active' : 'inactive'
      return `Updated the account for ${email}, setting the role to ${formatRoleLabel(role)} and marking the account as ${status}.`
    },
  },
  {
    pattern: /^Created user '([^']+)' with role '([^']+)'\.?$/i,
    format: ([, email, role]) =>
      `Created a user account for ${email} with the ${formatRoleLabel(role)} role.`,
  },
  {
    pattern: /^Deleted user account '([^']+)'\.?$/i,
    format: ([, email]) => `Permanently deleted the user account for ${email}.`,
  },
  {
    pattern: /^Registered account \(plan_slug=([^,]+), pending_verification=(True|False)\)\.?$/i,
    format: ([, planSlug, pending]) => {
      const slugClean = planSlug.trim().toLowerCase()
      if (slugClean !== 'none' || pending.toLowerCase() === 'true') {
        const planLabel = formatHumanToken(slugClean).replace(/\b\w/g, (ch) =>
          ch.toUpperCase(),
        )
        return `Created a new user account and selected the ${planLabel} plan, awaiting front-desk payment verification.`
      }
      return 'Created a new user account without selecting a membership plan.'
    },
  },
  {
    pattern: /^Blocked duplicate identity \(([^)]+)\)\.?$/i,
    format: ([, reason]) =>
      `Blocked registration because the submitted ${formatHumanToken(reason)} is already associated with an existing account.`,
  },
  {
    pattern: /^Registration attempted with an already registered email\.?$/i,
    format: () =>
      'Registration failed because an account with this email address already exists.',
  },
  {
    pattern: /^Invalid email or password\.?$/i,
    format: () => 'Sign-in failed due to an incorrect email address or password.',
  },
  {
    pattern: /^Login blocked because account is deactivated\.?$/i,
    format: () => 'Blocked sign-in because this account has been deactivated.',
  },
  {
    pattern: /^Direct login \(biometric verification temporarily disabled in development\)\.?$/i,
    format: () => 'Signed in to the account using email and password.',
  },
  {
    pattern: /^Direct Google login \(biometric verification temporarily disabled in development\)\.?$/i,
    format: () => 'Signed in to the account using Google Sign-In.',
  },
  {
    pattern: /^Verified face login via Face\+\+ \(confidence=([\d.]+),\s*distance=[\d.]+\)\.?$/i,
    format: ([, confidence]) => {
      const pct = Number(confidence)
      const pctLabel = Number.isFinite(pct) ? pct.toFixed(1) : confidence
      return `Verified identity via facial recognition during sign-in with a ${pctLabel}% match confidence.`
    },
  },
  {
    pattern: /^Verified face login \(distance=[\d.]+\)\.?$/i,
    format: () => 'Verified identity via facial recognition during sign-in.',
  },
  {
    pattern: /^(?:Face\+\+ mismatch|Face mismatch) \([^)]+\)\.?$/i,
    format: () =>
      'Facial recognition check failed during sign-in because the live capture did not match the enrolled profile.',
  },
  {
    pattern: /^Face\+\+ verification failed closed due to upstream service error\.?$/i,
    format: () =>
      'Facial recognition verification could not be completed due to a temporary service interruption.',
  },
  {
    pattern: /^Enrolled ID \(([^)]+)\) and live face biometric on first login\.?$/i,
    format: ([, idType]) =>
      `Enrolled government ID (${formatHumanToken(idType)}) and live facial recognition profile on first sign-in.`,
  },
  {
    pattern: /^User requested plan '([^']+)' \(PHP ([\d.,]+)\)(?:\s*[—-]\s*pending front-desk payment verification)?\.?$/i,
    format: ([, planName, price]) =>
      `Requested the ${planName} membership plan (${formatPhpAmount(price)}), pending front-desk payment verification.`,
  },
  {
    pattern: /^Invalid, expired, or already-used password reset token\.?$/i,
    format: () =>
      'Password reset attempt failed because the reset link is invalid, expired, or already used.',
  },
  {
    pattern: /^Concurrent or already-used password reset token\.?$/i,
    format: () =>
      'Password reset attempt failed because the reset link had already been used.',
  },
  {
    pattern: /^Incorrect current password supplied\.?$/i,
    format: () =>
      'Password change failed because the current password was incorrect.',
  },
  {
    pattern: /^Retrained XGBoost churn model \(accuracy=[^,]+,\s*updated=(\d+)\s*members?\)\.?$/i,
    format: ([, count]) => {
      const n = Number(count)
      const noun = n === 1 ? 'member' : 'members'
      return `Retrained the member retention prediction model and refreshed churn risk scores for ${count} ${noun}.`
    },
  },
  {
    pattern: /^Created membership plan '([^']+)' \(PHP ([\d.,]+)\)\.?$/i,
    format: ([, planName, price]) =>
      `Created the ${planName} membership plan priced at ${formatPhpAmount(price)}.`,
  },
  {
    pattern: /^Updated plan '([^']+)'\.?$/i,
    format: ([, planName]) => `Updated details for the ${planName} membership plan.`,
  },
  {
    pattern: /^Deactivated plan '([^']+)'\.?$/i,
    format: ([, planName]) => `Deactivated the ${planName} membership plan.`,
  },
  {
    pattern: /^Assigned '([^']+)' to (.+?) \(([^)]+)\)\s*[—-]\s*PHP ([\d.,]+)\.?$/i,
    format: ([, planName, name, code, paid]) =>
      `Assigned the ${planName} plan to ${name} (${code}) for ${formatPhpAmount(paid)}.`,
  },
  {
    pattern: /^Updated membership #(\d+) status=([^\s]+) paid_amount=(.+?)\.?$/i,
    format: ([, id, rawStatus, rawPaid]) => {
      const statusText = formatHumanToken(rawStatus)
      const numericPaid = Number(rawPaid)
      const paidSuffix =
        Number.isFinite(numericPaid) && numericPaid > 0
          ? ` with ${formatPhpAmount(rawPaid)} recorded`
          : ''
      return `Updated membership #${id} to ${statusText}${paidSuffix}.`
    },
  },
  {
    pattern: /^Activated (.+?) for Member #(\d+) \(([^,]+),\s*PHP ([\d.,]+)\)\.?$/i,
    format: ([, planName, memberId, ref, paid]) =>
      `Activated the ${planName} plan for Member #${memberId} after confirming a ${formatPhpAmount(paid)} payment (Reference: ${ref}).`,
  },
  {
    pattern: /^Confirmed PT payment for Member #(\d+) \(([^,]+),\s*([^,]+),\s*PHP ([\d.,]+)\)\.?$/i,
    format: ([, memberId, pkgName, ref, paid]) =>
      `Confirmed personal training payment of ${formatPhpAmount(paid)} for Member #${memberId} covering ${pkgName} (Reference: ${ref}).`,
  },
  {
    pattern: /^Created Xendit checkout for (.+?) \(₱([\d.,]+)\)\.\s*Invoice #(.+?)\.?$/i,
    format: ([, planName, price, invoiceId]) =>
      `Created an online payment checkout for the ${planName} plan (${formatPhpAmount(price)}) (Invoice #${invoiceId}).`,
  },
  {
    pattern: /^Created Xendit PT checkout for (.+?) with (.+?) \(₱([\d.,]+)\)\.\s*Invoice #(.+?)\.?$/i,
    format: ([, pkgName, trainerName, price, invoiceId]) =>
      `Created an online payment checkout for the ${pkgName} personal training package with Coach ${trainerName} (${formatPhpAmount(price)}) (Invoice #${invoiceId}).`,
  },
  {
    pattern: /^Rejected Xendit webhook callback: invalid callback token\.?$/i,
    format: () =>
      'Rejected an incoming payment notification because the security verification token was invalid.',
  },
  {
    pattern: /^Paired keycard ([^\s]+) \(([^)]+)\) to ([^\s.]+)\.?$/i,
    format: ([, maskedUid, label, memberCode]) =>
      `Paired keycard ${maskedUid} (${label}) to ${memberCode}.`,
  },
  {
    pattern: /^Updated card ([^\s]+) to ([^.]+)\.\s*Reason:\s*(.+)$/i,
    format: ([, maskedUid, rawStatus, rawReason]) => {
      const cleanReason = rawReason.trim().replace(/\.$/, '')
      const statusText = formatHumanToken(rawStatus)
      const reasonSuffix =
        cleanReason && cleanReason !== '-' ? `. Reason: ${cleanReason}.` : '.'
      return `Marked keycard ${maskedUid} as ${statusText}${reasonSuffix}`
    },
  },
  {
    pattern: /^Provisioned scanner '([^']+)' at '([^']+)'\.?$/i,
    format: ([, name, location]) =>
      `Registered a new access scanner named '${name}' at ${location}.`,
  },
  {
    pattern: /^Paired NFC card ([^\s]+) to ([^\s]+) via Smart Pairing Mode\.?$/i,
    format: ([, maskedUid, memberCode]) =>
      `Paired NFC keycard ${maskedUid} to ${memberCode} using Smart Pairing Mode.`,
  },
  {
    pattern: /^Flagged ([^\s]+) card \(([^)]+)\) tapped for ([^\s.]+)\.?$/i,
    format: ([, status, maskedUid, memberCode]) =>
      `Blocked door tap using a ${formatHumanToken(status)} keycard (${maskedUid}) linked to ${memberCode}.`,
  },
  {
    pattern: /^Manual check-in for (.+?)\.?$/i,
    format: ([, memberLabel]) =>
      `Checked in ${memberLabel} manually at the front desk.`,
  },
  {
    pattern: /^Checked out visit #(\d+) \(member_id=(\d+)\)\.?$/i,
    format: ([, visitId, memberId]) =>
      `Recorded check-out for Member #${memberId} (Visit #${visitId}).`,
  },
  {
    pattern: /^Registered member ([^\s]+) \(([^)]+)\)\.?$/i,
    format: ([, memberCode, memberName]) =>
      `Registered a new member profile for ${memberName} (${memberCode}).`,
  },
  {
    pattern: /^Deactivated member ([^\s]+) \(([^)]+)\)\.?$/i,
    format: ([, memberCode, memberName]) =>
      `Deactivated the member profile for ${memberName} (${memberCode}).`,
  },
  {
    pattern: /^Reactivated member ([^\s]+) \(([^)]+)\)\.?$/i,
    format: ([, memberCode, memberName]) =>
      `Reactivated the member profile for ${memberName} (${memberCode}).`,
  },
  {
    pattern: /^Permanently deleted member ([^\s]+) \(([^)]+)\)( and linked user account)?\.?$/i,
    format: ([, memberCode, memberName, linked]) =>
      linked
        ? `Permanently deleted the member profile for ${memberName} (${memberCode}) and its linked user account.`
        : `Permanently deleted the member profile for ${memberName} (${memberCode}).`,
  },
  {
    pattern: /^Created class session '([^']+)' \(#(\d+)\)\.?$/i,
    format: ([, classType, id]) => {
      const label = formatHumanToken(classType).replace(/\b\w/g, (ch) =>
        ch.toUpperCase(),
      )
      return `Scheduled a new ${label} group class session (#${id}).`
    },
  },
  {
    pattern: /^Deleted class session #(\d+)\.?$/i,
    format: ([, id]) => `Deleted group class session #${id}.`,
  },
  {
    pattern: /^Member ([^\s]+) enrolled in class #(\d+)\.?$/i,
    format: ([, memberCode, id]) =>
      `${memberCode} reserved a spot in group class session #${id}.`,
  },
  {
    pattern: /^Enrolled ([^\s]+) in class #(\d+)\.?$/i,
    format: ([, memberCode, id]) =>
      `Enrolled ${memberCode} into group class session #${id}.`,
  },
  {
    pattern: /^Member ([^\s]+) cancelled class #(\d+) reservation\.?$/i,
    format: ([, memberCode, id]) =>
      `${memberCode} cancelled their reservation for group class session #${id}.`,
  },
  {
    pattern: /^Removed member #(\d+) from class #(\d+)\.?$/i,
    format: ([, memberId, sessionId]) =>
      `Removed member #${memberId} from group class session #${sessionId}.`,
  },
  {
    pattern: /^Member ([^\s]+) requested PT with Coach #(\d+)\.?$/i,
    format: ([, memberCode, trainerId]) =>
      `${memberCode} requested a personal training session with Coach #${trainerId}.`,
  },
  {
    pattern: /^Approved PT booking #(\d+)\.?$/i,
    format: ([, id]) => `Approved personal training session #${id}.`,
  },
  {
    pattern: /^Rejected PT booking #(\d+)\.?$/i,
    format: ([, id]) => `Declined personal training session #${id}.`,
  },
  {
    pattern: /^Cancelled PT session #(\d+)\.?$/i,
    format: ([, id]) => `Cancelled personal training session #${id}.`,
  },
  {
    pattern: /^Deleted PT session #(\d+)\.?$/i,
    format: ([, id]) => `Deleted personal training session #${id}.`,
  },
  {
    pattern: /^Scheduled PT session #(\d+) for Member #(\d+)\.?$/i,
    format: ([, id, memberId]) =>
      `Scheduled personal training session #${id} for Member #${memberId}.`,
  },
  {
    pattern: /^Updated PT session #(\d+) \(([^)]+)\)\.?$/i,
    format: ([, id, rawFields]) => {
      const cleanFields = rawFields
        .split(',')
        .map((field) => formatHumanToken(field))
        .filter(Boolean)
      const suffix = cleanFields.length > 0 ? ` (${cleanFields.join(', ')})` : ''
      return `Updated personal training session #${id}${suffix}.`
    },
  },
  {
    pattern: /^Logged fitness progress for (.+?) \(([^)]+)\)\.?$/i,
    format: ([, name, code]) =>
      `Logged a fitness progress measurement for ${name} (${code}).`,
  },
  {
    pattern: /^Updated training\/meal blueprint for (.+?) \(([^)]+)\)\.?$/i,
    format: ([, name, code]) =>
      `Updated the workout and meal plan for ${name} (${code}).`,
  },
  {
    pattern: /^Generated AI retention strategy for member #(\d+) \(risk=([^)]+)\)\.?$/i,
    format: ([, memberId, riskTier]) =>
      `Generated an AI retention strategy for Member #${memberId} with ${riskTier.toLowerCase()} churn risk.`,
  },
  {
    pattern: /^Dispatched retention offer '([^']+)' to member #(\d+)\.?$/i,
    format: ([, title, memberId]) =>
      `Sent the retention offer '${title}' to Member #${memberId}.`,
  },
  {
    pattern: /^Exported ([^\s]+) (CSV|PDF) report \((.+)\)\.?$/i,
    format: ([, reportType, format, period]) =>
      `Exported the ${formatHumanToken(reportType)} report as a ${format.toUpperCase()} file for ${period}.`,
  },
  {
    pattern: /^Test SMS dispatch \(([^)]+)\) to ([^\s.]+)\.?$/i,
    format: ([, status, phone]) => {
      const outcome = status.toLowerCase() === 'sent' ? 'was sent' : 'could not be delivered'
      return `Test SMS message to ${phone} ${outcome}.`
    },
  },
]

export function formatAuditDetails(
  details: string | null | undefined,
  action?: string,
): string {
  const trimmed = details?.trim() ?? ''
  if (!trimmed) {
    return formatActionFallback(action)
  }

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      // Fall through to text rules
    }
  }

  for (const rule of LEGACY_REWRITE_RULES) {
    const match = trimmed.match(rule.pattern)
    if (match) {
      return rule.format(match)
    }
  }

  // Fallback safeguard for any unforeseen vendor/jargon phrase in old logs
  return trimmed
    .replace(/\bXendit\b/gi, 'online payment gateway')
    .replace(/\bFace\+\+\b/gi, 'facial recognition')
    .replace(/\bXGBoost\b/gi, 'retention prediction')
}
