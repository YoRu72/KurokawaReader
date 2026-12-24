# What the phone's processes use, once a second, while the file «$1» is there: written for the phone's own shell, with as few
# programs started as can be, since each costs the processor time that is measured. For phoneload.mjs, which reads it:
#   T <seconds since the phone started>      a new second          C <the first line of /proc/stat>
#   M <kB of memory still to be had>         N <pid> <name>        P <pid> <its /proc stat line>
#   K <pid>, then the stat line of each thread of the engine
#   sh phoneload.sh <flag file> <the app's package>
n=0; l=; e=
while [ -e "$1" ]; do
  if [ $((n % 4)) = 0 ]; then
    l=; e=
    for x in $(ps -A -o PID,NAME | grep -E " +($2|$2:manga|system_server|([^ ]*/)?surfaceflinger|[^ ]*webview[^ ]*:sandboxed_process[^ ]*) *$" | sed 's/^ *//; s/  */=/'); do
      l="$l ${x%%=*}"; echo "N ${x%%=*} ${x#*=}"; case "${x#*=}" in "$2:manga") e="${x%%=*}";; esac
    done
  fi
  read -r u r < /proc/uptime; echo "T $u"
  read -r c < /proc/stat; echo "C $c"
  while read -r k v r; do case "$k" in MemAvailable:) echo "M $v"; break;; esac; done < /proc/meminfo
  for p in $l; do { read -r s < "/proc/$p/stat"; } 2>/dev/null && echo "P $p $s"; done
  if [ -n "$e" ] && [ $((n % 2)) = 0 ]; then echo "K $e"; cat /proc/$e/task/*/stat 2>/dev/null; fi
  n=$((n + 1)); sleep 1
done
