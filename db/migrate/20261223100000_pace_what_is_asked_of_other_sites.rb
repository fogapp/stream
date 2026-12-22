# frozen_string_literal: true

# How fast each outside site may be asked, shared by every process (Pace),
# and where each creator's scan has got to (PROPOSAL §5.6).
class PaceWhatIsAskedOfOtherSites < ActiveRecord::Migration[8.1]
  def change
    create_table :outside_limits, id: :uuid do |t|
      t.string :name, null: false, index: { unique: true }
      t.float :tokens, null: false
      t.datetime :refilled_at, null: false
      t.datetime :held_until
      t.datetime :refused_at
      t.integer :refusals, null: false, default: 0
      t.string :said
      t.timestamps
    end

    change_table :creators, bulk: true do |t|
      t.datetime :scan_started_at
      t.string :scan_done, array: true, null: false, default: []
      t.datetime :scan_next_at
      t.integer :scan_every_hours, null: false, default: 24
      t.datetime :check_next_at
      t.string :identify_left, array: true, null: false, default: []
    end
    add_column :creator_channels, :check_next_at, :datetime
  end
end
