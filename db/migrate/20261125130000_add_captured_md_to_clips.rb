# frozen_string_literal: true

# "On this day" asked EXTRACT(MONTH/DAY FROM captured_at) of every clip on
# every Home load: nothing an index can answer. The month and day, kept on
# the row by Postgres itself (captured_at is UTC, as Rails writes it), are.
#
# Generated, so a replica still on the old code writes clips without knowing
# it's there. Adding a stored column rewrites the table, which home video
# libraries keep small enough to do in the release phase.
class AddCapturedMdToClips < ActiveRecord::Migration[8.1]
  disable_ddl_transaction!

  def up
    unless column_exists?(:clips, :captured_md)
      add_column :clips, :captured_md, :virtual, type: :integer, stored: true,
        as: "(EXTRACT(MONTH FROM captured_at) * 100 + EXTRACT(DAY FROM captured_at))::integer"
    end
    add_index :clips, %i[household_id captured_md], algorithm: :concurrently, if_not_exists: true
  end

  def down
    remove_index :clips, %i[household_id captured_md], algorithm: :concurrently, if_exists: true
    remove_column :clips, :captured_md, if_exists: true
  end
end
