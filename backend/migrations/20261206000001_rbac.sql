-- ============================================================================
-- MIGRATION: RBAC (ROLE-BASED ACCESS CONTROL) & SUPERADMIN ROLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS rbac_roles (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    label VARCHAR(100) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO rbac_roles (name, label, description, permissions, is_system)
VALUES
(
    'superadmin',
    'Super Admin',
    'Akses penuh seluruh sistem termasuk manajemen RBAC, role, dan akun pengguna.',
    '["dashboard","instructions","tracking","order_types","marketing","website","cashflow","billing","design","rbac"]'::jsonb,
    TRUE
),
(
    'admin',
    'Admin Operasional',
    'Akses operasional admin lengkap (tanpa akses manajemen RBAC).',
    '["dashboard","instructions","tracking","order_types","marketing","website","cashflow","billing","design"]'::jsonb,
    TRUE
),
(
    'design',
    'Tim Desain',
    'Akses khusus workspace antrean desain, upload preview & file CDR (data finansial disensor).',
    '["design"]'::jsonb,
    TRUE
)
ON CONFLICT (name) DO NOTHING;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(50);
ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(150) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_permissions JSONB;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_users_role_rbac'
    ) THEN
        ALTER TABLE users
            ADD CONSTRAINT fk_users_role_rbac
            FOREIGN KEY (role) REFERENCES rbac_roles(name) ON UPDATE CASCADE;
    END IF;
END$$;

-- Tetapkan d.candra sebagai Superadmin
UPDATE users
SET role = 'superadmin',
    full_name = CASE WHEN TRIM(full_name) = '' THEN 'Dimas Candra' ELSE full_name END,
    updated_at = NOW()
WHERE LOWER(username) = 'd.candra';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'impossible_user') THEN
    ALTER TABLE rbac_roles OWNER TO impossible_user;
    ALTER SEQUENCE IF EXISTS rbac_roles_id_seq OWNER TO impossible_user;
  END IF;
END $$;
