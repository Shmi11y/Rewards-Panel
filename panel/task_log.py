import re


POINTS_RESULT = re.compile(
    r"(?:pointsGained|获得积分)=(\d+)\s*\|\s*(?:currentBalance|当前余额|现余额)=(\d+)"
)

# These responses are followed by a separate activity result. Keep the raw
# diagnostics in the task log, but do not count them as another activity.
ACTIVITY_RESPONSE = re.compile(
    r"\[DEBUG\]\s+(?:MOBILE|DESKTOP)\s+"
    r"(?:\[URL-REWARD\] 响应|\[CLAIM-REWARD\] 领取响应)\s*\|"
)
