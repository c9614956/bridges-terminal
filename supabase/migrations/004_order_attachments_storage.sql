-- Bridges Terminal — Order Attachments Storage Bucket & Folder-Scoped RLS (M2)

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'order-attachments',
  'order-attachments',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "order_attachments_public_read" ON storage.objects;
CREATE POLICY "order_attachments_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'order-attachments');

DROP POLICY IF EXISTS "order_attachments_owner_insert" ON storage.objects;
CREATE POLICY "order_attachments_owner_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'order-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "order_attachments_owner_update" ON storage.objects;
CREATE POLICY "order_attachments_owner_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'order-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'order-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "order_attachments_owner_delete" ON storage.objects;
CREATE POLICY "order_attachments_owner_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'order-attachments'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
