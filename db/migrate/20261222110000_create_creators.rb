# frozen_string_literal: true

# Creators (PROPOSAL §5.6): a person followed across every channel, and what
# was found out about them, each fact with where it came from. A fact a
# person corrected, added or hid is theirs: no refresh writes it again. And
# the household's SearXNG, which searches the web for them.
class CreateCreators < ActiveRecord::Migration[8.1]
  def change
    create_table :creators, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.string :name, null: false
      t.string :real_name
      t.text :bio
      t.string :bio_source_url
      t.string :wikidata_id
      t.string :avatar_url
      t.string :banner_url
      t.string :locked_fields, array: true, null: false, default: []
      t.datetime :identified_at
      t.string :identify_error
      t.timestamps
      t.index %i[household_id wikidata_id], unique: true, where: "wikidata_id IS NOT NULL"
    end

    create_table :creator_facts, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }
      t.references :creator, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.string :kind, null: false
      t.string :key, null: false
      t.string :platform
      t.string :label
      t.string :value, null: false
      t.string :url
      t.string :source, null: false
      t.string :source_url
      t.jsonb :data, null: false, default: {}
      t.integer :position, null: false, default: 0
      t.boolean :edited, null: false, default: false
      t.boolean :hidden, null: false, default: false
      t.timestamps
      t.index %i[creator_id kind key], unique: true
    end

    create_table :web_search_settings, id: :uuid do |t|
      t.references :household, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: { unique: true }
      t.string :url, null: false
      t.boolean :enabled, null: false, default: true
      t.boolean :last_test_ok
      t.string :last_test_message
      t.datetime :last_tested_at
      t.timestamps
    end
  end
end
