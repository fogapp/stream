# frozen_string_literal: true

# Chrome reports a device that can't play sound as the same MediaError 3 as a
# decoder's, and it was learned as the file's failure. That lesson goes; what
# played (successes) stays.
class ForgetSoundOutputFailures < ActiveRecord::Migration[8.1]
  def up
    execute <<~'SQL'
      UPDATE playabilities
      SET failures = 0, last_failed_at = NULL, last_failure_class = NULL, last_failure_cause = NULL
      WHERE last_failure_cause ~ 'AUDIO_RENDERER_ERROR\M'
    SQL
  end

  def down; end
end
