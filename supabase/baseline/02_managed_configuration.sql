-- LOCAL/STAGING ONLY. Run after 01_application.sql on fresh Supabase stack.

BEGIN;

SET LOCAL search_path = public, pg_catalog;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('avatars', 'avatars', TRUE, NULL, NULL);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('bill-avatar-archive', 'bill-avatar-archive', FALSE, 2097152, ARRAY['image/jpeg']::text[]);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES ('payment-qr', 'payment-qr', FALSE, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp']::text[]);

CREATE POLICY "Allow authenticated users to upload avatars 1oj01fe_0" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated users to upload avatars 1oj01fe_2" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated users to upload avatars 1oj01fe_1" ON "storage"."objects" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((bucket_id = 'avatars'::text));

CREATE POLICY "bill_avatar_archive_owner_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((bucket_id = 'bill-avatar-archive'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "bill_avatar_archive_owner_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((bucket_id = 'bill-avatar-archive'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "payment_qr_owner_insert" ON "storage"."objects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((bucket_id = 'payment-qr'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

CREATE POLICY "payment_qr_owner_select" ON "storage"."objects" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((bucket_id = 'payment-qr'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)));

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='bill_shares') THEN ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."bill_shares"; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='bills') THEN ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."bills"; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='notifications') THEN ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."notifications"; END IF; END $$;

COMMIT;
