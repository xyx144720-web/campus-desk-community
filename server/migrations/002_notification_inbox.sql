-- Optional v2.9 feature; apply explicitly only after backup and review.
-- Never alter campus_state. The notification record has no free-form message text.
CREATE TABLE IF NOT EXISTS campus_notification_pairing (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  token_hash TEXT NOT NULL CHECK (length(token_hash)=64),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  minute_window INTEGER NOT NULL DEFAULT 0,
  minute_count INTEGER NOT NULL DEFAULT 0 CHECK (minute_count BETWEEN 0 AND 30)
) STRICT;
CREATE TABLE IF NOT EXISTS campus_notification_events (
  id TEXT PRIMARY KEY CHECK (length(id)=36),
  category TEXT NOT NULL CHECK (category IN ('delivery','course','fee')),
  detail TEXT NOT NULL CHECK (
    (category='delivery' AND detail IN ('cainiao','sf','jd','yto','zto','sto','yunda','ems','general')) OR
    (category='course' AND detail IN ('schedule_change','assignment','exam','classroom','general')) OR
    (category='fee' AND detail IN ('tuition','water','electricity','dorm','campus_card','general'))
  ),
  received_at INTEGER NOT NULL CHECK (received_at > 0),
  due_date TEXT CHECK (due_date IS NULL OR length(due_date)=10),
  dismissed INTEGER NOT NULL DEFAULT 0 CHECK(dismissed IN (0,1))
) STRICT;
CREATE INDEX IF NOT EXISTS campus_notification_recent ON campus_notification_events(dismissed, received_at);
