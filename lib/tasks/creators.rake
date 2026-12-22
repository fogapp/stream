# typed: false
# frozen_string_literal: true

namespace :creators do
  desc "Measure how well creators' videos are recognised, on real labelled ones (spec/fixtures/creators)"
  task evaluate: :environment do
    reports = Rails.root.glob("spec/fixtures/creators/*.json").sort.map { |path| Creators::Evaluation.run(JSON.parse(path.read)) }
    reports.each do |report|
      puts format("%-16s %3d judged  sure %3d, right %5.1f%%  offers %5.1f%% of what they're in", report.name, report.judged, report.sure,
        report.precision * 100, report.reach * 100)
      report.wrong.each { |miss| puts "    wrongly sure: #{miss.channel} — #{miss.title} (#{miss.label})" }
      report.missed.each { |miss| puts "    missed: #{miss.channel} — #{miss.title} (#{miss.role} #{miss.score})" }
    end
    sure = reports.sum(&:sure)
    puts format("%-16s sure %d, right %.1f%%", "All", sure, 100.0 * reports.sum(&:sure_right) / [ sure, 1 ].max)
  end
end
