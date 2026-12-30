extends Node

# Effekseer's plugin rounds the length of each frame to whole sixtieths of a second. Above 120 frames a second that
# is zero, and every effect stands still. So this counts the time and moves the effects on once enough has passed.

const STEP = 1.0 / 60.0

var time = 0.0

func _ready():
	process_priority = 100
	EffekseerSystem.set_process(false)

func _process(delta):
	time += delta
	#a little early rather than a frame late: at 60 frames a second every frame counts
	if(time > STEP * 0.75):
		EffekseerSystem.call("_process", time)
		time = 0.0