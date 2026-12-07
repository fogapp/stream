# frozen_string_literal: true

# A step's read stands still while someone watches (ToolRunner's hold), so
# its wall time was mostly waiting: a season's markers read "took" 4 h when
# the work was a fraction of it. duration_ms is now the work, and held_ms the
# wait. Nullable and without a default: adding it rewrites nothing, and the
# web replica still on the old code ignores it.
class AddHeldMsToAnalysisRuns < ActiveRecord::Migration[8.1]
  def change
    add_column :analysis_runs, :held_ms, :integer
  end
end
