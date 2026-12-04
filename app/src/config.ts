// Single place to set the VivoQuest Backend URL.
// For Expo Go on your phone (same Wi-Fi as your laptop):
// Run `ipconfig` in PowerShell, find your IPv4 Address (e.g. 192.168.1.42),
// and replace the IP below.
export const API_BASE_URL = "http://10.95.132.41:8000";
export const WEB_BASE_URL = API_BASE_URL.replace(/:8000$/, ":3000");
