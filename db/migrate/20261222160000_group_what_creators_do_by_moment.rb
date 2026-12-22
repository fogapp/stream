# frozen_string_literal: true

# Several channels cut the same bit of the same stream (PROPOSAL §5.6):
# which stream a video says it's from, which ones share a moment, and what
# their sound said when two were compared.
class GroupWhatCreatorsDoByMoment < ActiveRecord::Migration[8.1]
  def change
    add_column :creator_videos, :stream_on, :date
    # The same for every video of one moment, and whether their titles say so
    # or their sound.
    add_column :creator_videos, :moment, :string
    add_column :creator_videos, :moment_by, :string
    add_index :creator_videos, %i[creator_id moment], where: "moment IS NOT NULL"
    # An editor whose cut is the one to keep.
    add_column :creator_channels, :preferred, :boolean, null: false, default: false

    create_table :creator_comparisons, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      # YouTube ids, the lesser first.
      t.string :one, null: false
      t.string :other, null: false
      # Of the shorter one, how much is in the longer.
      t.float :shared, null: false
      t.boolean :same, null: false
      t.datetime :created_at, null: false
      t.index %i[creator_id one other], unique: true
    end
  end
end
