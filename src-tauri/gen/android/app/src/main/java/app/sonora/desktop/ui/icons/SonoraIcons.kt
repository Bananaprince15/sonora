package app.sonora.desktop.ui.icons

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.sonora.desktop.R

/** Centralized Phosphor-style vector icon registry for native Jetpack Compose UI. */
object SonoraIcons {
    val Home = R.drawable.ic_ph_home
    val HomeFill = R.drawable.ic_ph_home_fill
    val Search = R.drawable.ic_ph_search
    val SearchFill = R.drawable.ic_ph_search_fill
    val Library = R.drawable.ic_ph_library
    val LibraryFill = R.drawable.ic_ph_library_fill
    val Friends = R.drawable.ic_ph_friends
    val Settings = R.drawable.ic_ph_settings
    val PlayFill = R.drawable.ic_ph_play_fill
    val PauseFill = R.drawable.ic_ph_pause_fill
    val SkipBackFill = R.drawable.ic_ph_skip_back_fill
    val SkipForwardFill = R.drawable.ic_ph_skip_forward_fill
    val Shuffle = R.drawable.ic_ph_shuffle
    val Repeat = R.drawable.ic_ph_repeat
    val RepeatOnce = R.drawable.ic_ph_repeat_once
    val Heart = R.drawable.ic_ph_heart
    val HeartFill = R.drawable.ic_ph_heart_fill
    val Queue = R.drawable.ic_ph_queue
    val Sliders = R.drawable.ic_ph_sliders
    val Quotes = R.drawable.ic_ph_quotes
    val ChevronLeft = R.drawable.ic_ph_chevron_left
    val ChevronRight = R.drawable.ic_ph_chevron_right
    val ChevronDown = R.drawable.ic_ph_chevron_down
    val DotsThree = R.drawable.ic_ph_dots_three
    val Plus = R.drawable.ic_ph_plus
    val DownloadSimple = R.drawable.ic_ph_download_simple
    val Timer = R.drawable.ic_ph_timer
    val Pin = R.drawable.ic_ph_pin
    val PinFill = R.drawable.ic_ph_pin_fill
    val PlayNext = R.drawable.ic_ph_play_next
    val Trash = R.drawable.ic_ph_trash
    val Close = R.drawable.ic_ph_close
    val Refresh = R.drawable.ic_ph_refresh
    val MusicNote = R.drawable.ic_ph_music_note
    val Edit = R.drawable.ic_ph_edit
    val Sort = R.drawable.ic_ph_sort
    val Check = R.drawable.ic_ph_check
    val Import = R.drawable.ic_ph_import
    val Share = R.drawable.ic_ph_share
    val VolumeMute = R.drawable.ic_ph_volume_mute
    val VolumeLow = R.drawable.ic_ph_volume_low
    val VolumeHigh = R.drawable.ic_ph_volume_high
    val ShareNetwork = R.drawable.ic_ph_share_network
    val CloudRain = R.drawable.ic_ph_cloud_rain
    val User = R.drawable.ic_ph_user
    val Bell = R.drawable.ic_ph_bell
    val Bluetooth = R.drawable.ic_ph_bluetooth
    val Headphones = R.drawable.ic_ph_headphones
    val Usb = R.drawable.ic_ph_usb
}

@Composable
fun PhIcon(
    @DrawableRes resId: Int,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    tint: Color = Color.White,
    size: Dp = 22.dp
) {
    Icon(
        painter = painterResource(id = resId),
        contentDescription = contentDescription,
        tint = tint,
        modifier = modifier.size(size)
    )
}
