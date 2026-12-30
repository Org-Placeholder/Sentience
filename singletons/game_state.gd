extends Node


# Declare member variables here. Examples:
# var a = 2
# var b = "text"
var max_level = 5
var game_playing = true
var alive = true
var damage_modulate = 0
var level_num = 0
#what every level needs, see _ready
var level_parts = []
# Called when the node enters the scene tree for the first time.
func _ready():
	#a browser takes a second or more to unpack these. So there they are loaded once, while the game starts,
	#instead of again for a level or a retry
	if(OS.has_feature("HTML5")):
		for path in ["res://utility_scenes/player.tscn", "res://assets/images/bgs/gray.png", "res://assets/images/damage.png", "res://assets/scifitilemap.tres"]:
			level_parts.append(load(path))

func hit():
	damage_modulate = lerp(damage_modulate, 1, 0.8)
	
func get_damage_visiblity():
	return damage_modulate

func _process(delta):
	damage_modulate = lerp(damage_modulate, 0, 0.03)
