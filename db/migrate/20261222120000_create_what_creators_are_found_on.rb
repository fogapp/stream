# frozen_string_literal: true

# What discovery finds for a creator (PROPOSAL §5.6): the channels they're
# on and the videos there, each with its role, its score and its reasons.
class CreateWhatCreatorsAreFoundOn < ActiveRecord::Migration[8.1]
  def change
    create_table :creator_channels, id: :uuid do |t|
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.string :youtube_id, null: false
      t.string :title, null: false
      t.string :handle
      t.text :description
      t.string :avatar_url
      t.bigint :subscribers
      t.string :role, null: false, default: "unrelated"
      t.string :rule, null: false, default: "ask"
      t.boolean :rule_by_hand, null: false, default: false
      t.float :score, null: false, default: 0
      t.jsonb :reasons, null: false, default: []
      t.integer :uploads, null: false, default: 0
      t.float :linked, null: false, default: 0
      t.float :named, null: false, default: 0
      t.boolean :hosted, null: false, default: false
      t.datetime :last_upload_at
      t.datetime :checked_at
      t.datetime :listed_at
      t.string :check_error
      t.timestamps
      t.index %i[creator_id youtube_id], unique: true
    end

    create_table :creator_videos, id: :uuid do |t|
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.references :creator_channel, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.string :youtube_id, null: false
      t.string :title, null: false
      t.text :description
      t.float :duration
      t.bigint :views
      t.datetime :published_at
      t.boolean :short, null: false, default: false
      t.string :role, null: false, default: "unrelated"
      t.float :score, null: false, default: 0
      t.jsonb :reasons, null: false, default: []
      t.boolean :ignored, null: false, default: false
      t.string :model_role
      t.float :model_score
      t.datetime :model_asked_at
      t.timestamps
      t.index %i[creator_id youtube_id], unique: true
      t.index %i[creator_id role published_at]
    end

    add_column :creators, :topics, :jsonb, null: false, default: []
    add_column :creators, :around, :jsonb, null: false, default: {}
    add_column :creators, :discovered_at, :datetime
    add_column :creators, :discover_error, :string
    add_column :creators, :seen_at, :datetime
  end
end
