# Adds the Live Activity of open problems to the iOS project, once
# (docs/NOTIFICATIONS.md, "Live notification"). Idempotent: running it again
# changes nothing. Run after scripts/add-widget-extension.rb.
#
#   cd app && bundle exec ruby scripts/add-live-activity.rb
#
# What it does to ios/App/App.xcodeproj:
# - KubernannyWidget/LiveIncidentAttributes.swift into the App AND the
#   KubernannyWidget target (ActivityKit matches the two by that type);
# - KubernannyWidget/LiveIncidentActivity.swift into the widget target;
# - App/LiveIncidents.swift into the App target;
# - NSSupportsLiveActivities = YES in App/Info.plist.
# Registering LiveIncidentActivity in the WidgetBundle and the JS bridge are
# code changes, not project changes (see the pull request).
require 'xcodeproj'

ROOT = File.expand_path('../ios/App', __dir__)
PROJECT = File.join(ROOT, ENV.fetch('XCODEPROJ', 'App.xcodeproj'))

project = Xcodeproj::Project.open(PROJECT)
app = project.targets.find { |t| t.name == 'App' } or abort('no App target')
widget = project.targets.find { |t| t.name == 'KubernannyWidget' } or abort('no KubernannyWidget target: run add-widget-extension.rb first')

def group_for(project, path)
  project.main_group.children.find { |g| g.respond_to?(:path) && g.path == path } or abort("no group #{path}")
end

def add(group, file, targets)
  ref = group.files.find { |f| f.path == file } || group.new_reference(file)
  targets.each do |t|
    t.add_file_references([ref]) unless t.source_build_phase.files_references.include?(ref)
  end
end

widget_group = group_for(project, 'KubernannyWidget')
app_group = group_for(project, 'App')
add(widget_group, 'LiveIncidentAttributes.swift', [app, widget])
add(widget_group, 'LiveIncidentActivity.swift', [widget])
add(app_group, 'LiveIncidents.swift', [app])
project.save

plist_path = File.join(ROOT, 'App/Info.plist')
plist = Xcodeproj::Plist.read_from_path(plist_path)
unless plist['NSSupportsLiveActivities']
  plist['NSSupportsLiveActivities'] = true
  Xcodeproj::Plist.write_to_path(plist, plist_path)
end
puts 'Live Activity files added to App and KubernannyWidget'
