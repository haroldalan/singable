---
layout: default
title: Romanized K-pop and J-pop lyrics for Spotify
---
{% capture my_readme %}{% include_relative README.md %}{% endcapture %}
{% comment %}The theme's header already shows the name and tagline: the README's heading and tagline are left out here.{% endcomment %}
{{ my_readme | replace: '# Singable', '' | replace: "**Sing along to K-pop on Spotify. Every line romanized, in its own script and in your language, inside Spotify's own lyrics.**", '' | replace: '> [!NOTE]', '> **Note:**' | replace: '> [!WARNING]', '> **Warning:**' | replace: '> [!IMPORTANT]', '> **Important:**' | replace: '<details>', '' | replace: '</details>', '' | replace: '<summary>Install from a release zip instead (developer mode)</summary>', '#### Install from a release zip instead (developer mode)' | replace: '<div align="center">', '<div align="center" markdown="1">' }}
