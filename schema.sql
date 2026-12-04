
-- =====================================================
-- FAMILJEHUB V1.3.1
-- Databasstruktur och säkerhetsregler
-- Säkerhetskopia: 2026-12-04
--
-- Kör endast i ett nytt Supabase-projekt.
-- Kör inte i befintlig produktionsdatabas.
-- =====================================================

BEGIN;

-- =====================================================
-- 1. TABELLER
-- =====================================================

CREATE TABLE public.families (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE public.members (
    user_id uuid PRIMARY KEY
        REFERENCES auth.users(id) ON DELETE CASCADE,
    family_id uuid NOT NULL
        REFERENCES public.families(id),
    name text NOT NULL
        CHECK (length(name) BETWEEN 1 AND 60),
    color text DEFAULT '#527966',
    role text NOT NULL DEFAULT 'member'
        CHECK (role IN ('admin', 'member'))
);

CREATE TABLE public.invites (
    code uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id uuid NOT NULL
        REFERENCES public.families(id),
    expires timestamptz NOT NULL
        DEFAULT now() + interval '24 hours'
);

CREATE TABLE public.entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id uuid NOT NULL
        REFERENCES public.families(id),
    author uuid NOT NULL
        REFERENCES auth.users(id),
    kind text NOT NULL CHECK (
        kind IN (
            'shopping',
            'calendar',
            'chat',
            'meals',
            'tasks',
            'notes'
        )
    ),
    title text NOT NULL
        CHECK (length(title) BETWEEN 1 AND 500),
    detail text
        CHECK (length(detail) <= 10000),
    day date,
    recipient uuid
        REFERENCES auth.users(id),
    done boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (recipient IS NULL OR kind = 'chat')
);

-- =====================================================
-- 2. ROW LEVEL SECURITY
-- =====================================================

ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;

-- =====================================================
-- 3. DATABASFUNKTIONER
-- =====================================================

-- Hämta användarens familjegrupp

CREATE OR REPLACE FUNCTION public.my_family_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT family_id
    FROM public.members
    WHERE user_id = auth.uid();
$function$;

-- Skapa en ny familjegrupp

CREATE OR REPLACE FUNCTION public.create_family(
    p_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_family_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Inloggning krävs';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.members
        WHERE user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Du tillhör redan en familj';
    END IF;

    INSERT INTO public.families DEFAULT VALUES
    RETURNING id INTO v_family_id;

    INSERT INTO public.members (
        user_id,
        family_id,
        name,
        role
    )
    VALUES (
        auth.uid(),
        v_family_id,
        p_name,
        'admin'
    );

    RETURN v_family_id;
END;
$function$;

-- Skapa engångsinbjudan
-- Endast familjens administratör

CREATE OR REPLACE FUNCTION public.create_invite()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_family_id uuid;
    v_code uuid;
BEGIN
    SELECT family_id INTO v_family_id
    FROM public.members
    WHERE user_id = auth.uid()
    AND role = 'admin';

    IF v_family_id IS NULL THEN
        RAISE EXCEPTION 'Administratörsbehörighet krävs';
    END IF;

    INSERT INTO public.invites (family_id)
    VALUES (v_family_id)
    RETURNING code INTO v_code;

    RETURN v_code;
END;
$function$;

-- Anslut till befintlig familj
-- Inbjudningskoden förbrukas vid anslutning

CREATE OR REPLACE FUNCTION public.join_family(
    p_code uuid,
    p_name text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_family_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Inloggning krävs';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.members
        WHERE user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Du tillhör redan en familj';
    END IF;

    DELETE FROM public.invites
    WHERE code = p_code
    AND expires > now()
    RETURNING family_id INTO v_family_id;

    IF v_family_id IS NULL THEN
        RAISE EXCEPTION 'Ogiltig eller utgången inbjudan';
    END IF;

    INSERT INTO public.members (
        user_id,
        family_id,
        name,
        role
    )
    VALUES (
        auth.uid(),
        v_family_id,
        p_name,
        'member'
    );

    RETURN v_family_id;
END;
$function$;

-- =====================================================
-- 4. FUNKTIONSBEHÖRIGHETER
-- =====================================================

REVOKE ALL ON FUNCTION
    public.my_family_id(),
    public.create_family(text),
    public.create_invite(),
    public.join_family(uuid, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.my_family_id(),
    public.create_family(text),
    public.create_invite(),
    public.join_family(uuid, text)
TO authenticated;

-- =====================================================
-- 5. RLS-SÄKERHETSREGLER
-- =====================================================

-- Läs endast den egna familjegruppen

CREATE POLICY family_select
ON public.families
FOR SELECT
TO authenticated
USING (
    id = public.my_family_id()
);

-- Läs endast medlemmar i den egna familjen

CREATE POLICY members_select
ON public.members
FOR SELECT
TO authenticated
USING (
    family_id = public.my_family_id()
);

-- Redigera endast den egna profilen

CREATE POLICY members_update_own
ON public.members
FOR UPDATE
TO authenticated
USING (
    user_id = auth.uid()
)
WITH CHECK (
    user_id = auth.uid()
);

-- Läs familjens poster
-- Privata meddelanden är endast synliga
-- för avsändaren och mottagaren

CREATE POLICY entries_select
ON public.entries
FOR SELECT
TO authenticated
USING (
    family_id = public.my_family_id()
    AND (
        recipient IS NULL
        OR author = auth.uid()
        OR recipient = auth.uid()
    )
);

-- Skapa poster inom den egna familjen

CREATE POLICY entries_insert
ON public.entries
FOR INSERT
TO authenticated
WITH CHECK (
    family_id = public.my_family_id()
    AND author = auth.uid()
    AND (
        recipient IS NULL
        OR EXISTS (
            SELECT 1
            FROM public.members m
            WHERE m.user_id = entries.recipient
            AND m.family_id = entries.family_id
        )
    )
);

-- Redigera familjens poster
-- Chattmeddelanden får inte redigeras

CREATE POLICY entries_update
ON public.entries
FOR UPDATE
TO authenticated
USING (
    family_id = public.my_family_id()
    AND kind <> 'chat'
)
WITH CHECK (
    family_id = public.my_family_id()
    AND kind <> 'chat'
);

-- Radera poster inom den egna familjen
-- Chattmeddelanden får endast raderas av avsändaren

CREATE POLICY entries_delete
ON public.entries
FOR DELETE
TO authenticated
USING (
    family_id = public.my_family_id()
    AND (
        kind <> 'chat'
        OR author = auth.uid()
    )
);

-- =====================================================
-- 6. TABELLBEHÖRIGHETER
-- =====================================================

REVOKE ALL ON TABLE
    public.families,
    public.members,
    public.invites,
    public.entries
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.families
TO authenticated;

GRANT SELECT ON public.members
TO authenticated;

GRANT SELECT, INSERT, DELETE
ON public.entries
TO authenticated;

-- =====================================================
-- 7. KOLUMNBEHÖRIGHETER
-- =====================================================

-- Medlemmar får endast ändra namn och profilfärg

GRANT UPDATE (name, color)
ON public.members
TO authenticated;

-- Tillåt redigering av utvalda fält

GRANT UPDATE (title, detail, day, done)
ON public.entries
TO authenticated;

-- =====================================================
-- 8. SYNKRONISERING
-- =====================================================

-- FamiljeHub V1.3.1 använder automatisk hämtning
-- av data via appen.
--
-- Tabellerna läggs därför inte till i
-- supabase_realtime-publicationen.

COMMIT;

-- =====================================================
-- SLUT PÅ SCHEMA.SQL
-- FAMILJEHUB V1.3.1
-- =====================================================
