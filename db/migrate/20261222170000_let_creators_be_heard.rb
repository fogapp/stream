# frozen_string_literal: true

# A creator's voice, learned from their own videos, and how much of an
# unsure one it's in (PROPOSAL §5.6).
class LetCreatorsBeHeard < ActiveRecord::Migration[8.1]
  def change
    create_table :creator_voices, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: { unique: true }
      # Which model made it: another's can't be compared with it.
      t.string :model
      t.float :print, array: true, null: false, default: []
      t.integer :videos, null: false, default: 0
      t.datetime :learned_at
      t.datetime :tried_at
      t.string :last_error
      t.timestamps
    end

    # The share of what was listened to that's them.
    add_column :creator_videos, :voice_share, :float
    add_column :creator_videos, :voice_checked_at, :datetime
  end
end
