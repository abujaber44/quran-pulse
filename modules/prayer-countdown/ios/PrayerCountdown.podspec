Pod::Spec.new do |s|
  s.name = 'PrayerCountdown'
  s.version = '1.0.0'
  s.summary = 'Live Activity countdown to the next prayer'
  s.author = 'Quran Pulse'
  s.homepage = 'https://github.com/abujaber44/quran-pulse'
  s.license = 'MIT'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end
