"""Seed / reset Super Admin login for aravindan9302@gmail.com."""
import hashlib
import os

import psycopg2

email = "aravindan9302@gmail.com"
password = "Money@123"
hash_ = hashlib.sha256(password.encode("utf-8")).hexdigest()

conn = psycopg2.connect(
    host=os.environ.get("PGHOST", "65.0.242.120"),
    port=int(os.environ.get("PGPORT", "5432")),
    dbname=os.environ.get("PGDATABASE", "krios"),
    user=os.environ.get("PGUSER", "postgres"),
    password=os.environ.get("PGPASSWORD", "abc123"),
    connect_timeout=30,
)
conn.autocommit = True
cur = conn.cursor()

cur.execute(
    "SELECT id, email, role, status FROM users WHERE lower(email)=lower(%s)",
    (email,),
)
existing = cur.fetchone()
print("existing", existing)

if existing:
    cur.execute(
        """
        UPDATE users SET
          passwordhash = %s,
          role = 'SUPER_ADMIN',
          permissions = 'all',
          outlet = 'All',
          status = 'Active',
          "lastLogin" = 'seed',
          updatedon = CURRENT_DATE,
          updatedby = 'system'
        WHERE id = %s
        RETURNING id, email, role, status
        """,
        (hash_, existing[0]),
    )
    print("updated", cur.fetchone())
else:
    cur.execute(
        """
        SELECT id FROM organizations
        WHERE coalesce(status, '') <> 'Inactive'
        ORDER BY id
        LIMIT 1
        """
    )
    org = cur.fetchone()
    org_id = org[0] if org else 0
    print("org_id", org_id)
    cur.execute(
        """
        INSERT INTO users (
          "orgId", "locationId", name, email, phone, role, outlet,
          permissions, "lastLogin", status, passwordhash, language,
          createdby, createdon, updatedby, updatedon
        ) VALUES (
          %s, 0, %s, %s, %s, %s, %s,
          %s, %s, %s, %s, %s,
          %s, CURRENT_DATE, %s, CURRENT_DATE
        )
        RETURNING id, email, role, status
        """,
        (
            org_id,
            "Aravindan",
            email,
            "",
            "SUPER_ADMIN",
            "All",
            "all",
            "seed",
            "Active",
            hash_,
            "en",
            "system",
            "system",
        ),
    )
    print("created", cur.fetchone())

cur.close()
conn.close()
