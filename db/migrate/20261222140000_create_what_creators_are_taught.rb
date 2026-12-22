# frozen_string_literal: true

# What people said about videos found for a creator, and the small models
# trained on it (PROPOSAL §5.6).
class CreateWhatCreatorsAreTaught < ActiveRecord::Migration[8.1]
  def change
    create_table :creator_verdicts, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :user, type: :uuid, foreign_key: { on_delete: :nullify }
      t.string :youtube_id, null: false
      t.string :title, null: false
      t.string :reason, null: false
      # What the video looked like then, so it can be learned from after it's gone.
      t.jsonb :features, null: false, default: {}
      # Whether Stream had it down as theirs, and to their taste, beforehand.
      t.float :match_said, null: false
      t.float :taste_said
      # What undoing it puts back.
      t.string :channel_rule_before
      t.uuid :creator_channel_id
      t.boolean :file_deleted, null: false, default: false
      t.boolean :was_kept, null: false, default: false
      t.timestamps
      t.index %i[creator_id youtube_id], unique: true
    end

    create_table :creator_models, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.string :kind, null: false
      t.integer :version, null: false
      t.boolean :current, null: false, default: false
      t.jsonb :weights, null: false, default: {}
      t.integer :examples, null: false
      # Of verdicts it hadn't seen, and without any model.
      t.float :right, null: false
      t.float :right_without, null: false
      t.datetime :created_at, null: false
      t.index %i[creator_id kind version], unique: true
      t.index %i[creator_id kind], unique: true, where: "current", name: "index_creator_models_on_the_current_one"
    end

    add_column :creator_videos, :taste_score, :float
    # What a trained model set aside, and which: "match" or "taste".
    add_column :creator_videos, :hidden_by, :string
  end
end
