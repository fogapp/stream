# frozen_string_literal: true

# A profile following a creator (PROPOSAL §5.6): told of new videos, and
# given a row of them on Home.
class CreateCreatorFollows < ActiveRecord::Migration[8.1]
  def change
    create_table :creator_follows, id: :uuid do |t|
      t.references :profile, type: :uuid, null: false, index: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.timestamps
      t.index %i[profile_id creator_id], unique: true
    end
  end
end
