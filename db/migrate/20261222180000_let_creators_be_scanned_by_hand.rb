# frozen_string_literal: true

# Whether creators are scanned for on a schedule, and when somebody last
# asked for a scan that hasn't finished (PROPOSAL §5.6).
class LetCreatorsBeScannedByHand < ActiveRecord::Migration[8.1]
  def change
    add_column :app_settings, :scan_creators, :boolean, null: false, default: false
    add_column :creators, :scan_asked_at, :datetime
  end
end
